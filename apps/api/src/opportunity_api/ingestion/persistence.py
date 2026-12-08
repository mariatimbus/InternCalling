"""Persistence: create-or-update opportunities without duplicates.

The shared deduplicator checks provider identity, canonical URL, then a
conservative fallback fingerprint. Conflicts require review rather than merging.
Repeated imports preserve row IDs and avoid duplicate rows; A15 still counts
unchanged matched upserts as updates.

``NormalizedOpportunity`` remains the existing normalize/validate contract at
this import path. New postings are inactive pending publication review, unless the
store runs with ``publish=True``: then in-scope postings that need no review go live.
"""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, PrivateAttr, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, defer

from opportunity_api.models import (
    Opportunity,
    OpportunityDegreeLevel,
    OpportunitySourceAlias,
    OpportunityType,
)

from .countries import parse_location
from .dedupe import (
    Deduplicator,
    explicit_id,
    is_aggregator_source,
    is_official_promotion,
    is_official_source,
    storage_id,
    utc,
)
from .descriptions import load_missing_descriptions
from .normalize import canonical_url, clean_text
from .report import IngestionError, Notice

UpsertResult = Literal["created", "updated", "duplicate", "promoted"]
Prediction = Literal["create", "update", "duplicate", "promoted"]


def _same(previous, value) -> bool:
    if isinstance(previous, datetime) and isinstance(value, datetime):
        return utc(previous) == utc(value)
    return previous == value


class NormalizedOpportunity(BaseModel):
    """Validated, typed record ready for persistence."""

    model_config = ConfigDict(str_strip_whitespace=True)

    source: str = Field(min_length=1, max_length=100)
    source_id: str | None = Field(default=None, max_length=255)
    url: str = Field(min_length=1, max_length=512)
    title: str = Field(min_length=1, max_length=255)
    organization: str | None = Field(default=None, max_length=255)
    description: str | None = None
    opportunity_type: OpportunityType = OpportunityType.internship
    location: str | None = Field(default=None, max_length=255)
    deadline: datetime | None = None
    posted_at: datetime | None = None
    degree_level: OpportunityDegreeLevel | None = None
    study_year: list[int] | None = None
    # Derived from location by the validator below; never taken from the source.
    country: str | None = None
    city: str | None = None
    is_remote: bool = False
    is_active: Literal[False] = False
    _requires_review: bool = PrivateAttr(default=False)
    _review_notices: tuple[Notice, ...] = PrivateAttr(default=())
    _review_reason: str | None = PrivateAttr(default=None)
    # When the employer's own page was fetched and checked (career pages only).
    _verified_at: datetime | None = PrivateAttr(default=None)

    @field_validator("title", "organization", "location", mode="before")
    @classmethod
    def _clean_text(cls, value):
        if isinstance(value, str):
            if "\x00" in value:
                raise ValueError("NUL is not allowed")
            return clean_text(value)
        return value

    @field_validator("source_id", mode="before")
    @classmethod
    def _source_identity(cls, value):
        if isinstance(value, str):
            if "\x00" in value:
                raise ValueError("NUL is not allowed")
            # Preserve meaningful internal whitespace in opaque provider IDs.
            # Outer trimming matches the existing A14 RawOpportunity contract.
            return value.strip() or None
        return value

    @field_validator("url")
    @classmethod
    def _official_url(cls, value: str) -> str:
        return canonical_url(value)

    @model_validator(mode="after")
    def _derive_place(self):
        self.country, self.city, self.is_remote = parse_location(self.location, self.url)
        return self

    @field_validator("deadline", "posted_at")
    @classmethod
    def _utc_dates(cls, value: datetime | None) -> datetime | None:
        if value is not None:
            if value.tzinfo is None or value.utcoffset() is None:
                raise ValueError("An explicit timezone is required for a timestamp")
            return value.astimezone(UTC)
        return None

    @field_validator("study_year", mode="before")
    @classmethod
    def _study_year_values(cls, value: list[int] | None) -> list[int] | None:
        if value is not None and not value:
            return None
        if value is not None:
            if not isinstance(value, list) or any(
                type(n) is not int or not 1 <= n <= 6 for n in value
            ):
                raise ValueError("Study years must be integers 1-6")
            return sorted(set(value))
        return None


DERIVED_PLACE = frozenset({"country", "city", "is_remote"})


def _row_values(record: NormalizedOpportunity) -> dict[str, object]:
    return record.model_dump(exclude={"source_id", "source", "is_active"})


def _review_target(row: Opportunity, record: NormalizedOpportunity, *, changed: bool):
    """Review status and reason an upsert leaves on ``row``.

    A reviewer's decision stands while the posting is unchanged; a changed posting that
    still needs review waits again. A posting the rules now accept leaves the queue.
    """
    status = row.review_status
    if record._requires_review:
        if status in ("approved", "rejected") and not changed:
            return status, row.review_reason
        return "pending", record._review_reason
    return (None, None) if status == "pending" else (status, row.review_reason)


@dataclass(frozen=True)
class _PreviewRow:
    """Detached identity facts, never an ORM object or a fabricated canonical ID."""

    id: UUID | None
    source: str
    source_id: str | None
    url: str
    title: str
    organization: str | None
    location: str | None
    deadline: datetime | None
    opportunity_type: OpportunityType

    @classmethod
    def copy(cls, record, *, row_id: UUID | None, source_id: str | None):
        return cls(
            id=row_id,
            source=record.source,
            source_id=source_id,
            url=record.url,
            title=record.title,
            organization=record.organization,
            location=record.location,
            deadline=record.deadline,
            opportunity_type=record.opportunity_type,
        )


class _PreviewState:
    """Run-local catalogue simulation using the same Deduplicator as A15 upserts."""

    def __init__(self, rows: Iterable[Opportunity], aliases: Iterable[OpportunitySourceAlias] = ()):
        self.index = Deduplicator()
        copies = {}
        for row in rows:
            # Stored URL hashes are fallback identities, not native provider IDs.
            copies[row.id] = _PreviewRow.copy(row, row_id=row.id, source_id=explicit_id(row))
            self.index.remember(copies[row.id])
        for alias in aliases:
            if (copy := copies.get(alias.opportunity_id)) is not None:
                self.index.remember_alias(alias.source, alias.source_id, copy)

    def predict(self, record: NormalizedOpportunity) -> Prediction:
        """What saving this record would do: ``create``, ``update``, ``promoted`` or ``duplicate``.

        Used by dry runs; the decision is applied only to this in-memory copy of the
        catalogue, never to the database.
        """
        match = self.index.find(record, allow_update=True)
        if is_official_promotion(record, match):
            existing = match.record
            promoted = _PreviewRow.copy(record, row_id=existing.id, source_id=record.source_id)
            self.index.replace(existing, promoted)
            self.index.remember_alias(existing.source, existing.source_id, promoted)
            return "promoted"
        if match is not None:
            existing = match.record
            if match.kind == "fingerprint" or existing.source != record.source:
                return "duplicate"
            replacement = _PreviewRow.copy(
                record,
                row_id=existing.id,
                source_id=explicit_id(existing) or record.source_id,
            )
            self.index.replace(existing, replacement)
            return "update"
        self.index.remember(_PreviewRow.copy(record, row_id=None, source_id=record.source_id))
        return "create"


class OpportunityStore:
    """Session-bound create/update gateway for opportunities."""

    def __init__(self, session: Session, *, publish: bool = False) -> None:
        self.session = session
        self.publish = publish
        self._index: Deduplicator | None = None
        self._by_source: dict[str, dict[str, Opportunity]] = defaultdict(dict)
        self._preview: _PreviewState | None = None

    def reset_index(self) -> None:
        """Forget the identity index so the next lookup rebuilds it from the database."""
        self._index = None

    def _identity_rows(self) -> Iterable[Opportunity]:
        # Every column except the description. Descriptions are about 95% of a row's
        # size, and reading all of them on every run (hidden postings included) was the
        # main cause of the Supabase egress overage in Nov/Dec 2026.
        with self.session.no_autoflush:
            yield from self.session.scalars(
                select(Opportunity).options(
                    defer(Opportunity.description), defer(Opportunity.description_en)
                )
            )

    def _load_live_descriptions(self, rows: dict[UUID, Opportunity]) -> None:
        """Fill in the descriptions of live postings with one query.

        Updates compare every field, so a matched row needs its description. Matched
        rows are almost always live, so loading only those keeps a run at a fixed
        number of reads. A hidden row that comes back loads its own on first use.
        """
        load_missing_descriptions(self.session, rows.values(), Opportunity.is_active)

    def _alias_rows(self) -> Iterable[OpportunitySourceAlias]:
        with self.session.no_autoflush:
            yield from self.session.scalars(select(OpportunitySourceAlias))

    def _identities(self) -> Deduplicator:
        if self._index is None:
            self._index = Deduplicator()
            self._by_source = defaultdict(dict)
            # One snapshot per run (rebuilt only after a rollback), not one per source.
            rows = {}
            for row in self._identity_rows():
                self._remember(row)
                rows[row.id] = row
            self._load_live_descriptions(rows)
            for alias in self._alias_rows():
                if (row := rows.get(alias.opportunity_id)) is not None:
                    self._index.remember_alias(alias.source, alias.source_id, row)
        return self._index

    def _remember(self, row: Opportunity) -> None:
        assert self._index is not None
        self._index.remember(row)
        if row.source_id:
            self._by_source[row.source][row.source_id] = row

    def begin_preview(self) -> None:
        """Fresh detached catalogue per run; keep it across source index resets."""
        self._preview = _PreviewState(list(self._identity_rows()), self._alias_rows())

    def end_preview(self) -> None:
        """Drop the dry-run copy of the catalogue."""
        self._preview = None

    def _find(self, record: NormalizedOpportunity) -> Opportunity | None:
        match = self._identities().find(record, allow_update=True)
        return match.record if match else None

    def classify(self, record: NormalizedOpportunity) -> Literal["create", "update"]:
        """Read-only dry-run decision: would this record create or update?"""
        return "update" if self._find(record) is not None else "create"

    def preview(self, record: NormalizedOpportunity) -> Prediction:
        """Predict and apply identity changes only to the run-local detached snapshot."""
        if self._preview is None:
            self.begin_preview()
        assert self._preview is not None
        return self._preview.predict(record)

    def has_possible_aggregator_duplicate(self, record: NormalizedOpportunity) -> bool:
        """Flag a search candidate for review using the detached catalogue snapshot."""
        assert self._preview is not None

        def role_key(row):
            return tuple(
                (clean_text(value) or "").casefold()
                for value in (row.organization, row.title, row.location)
            )

        key = role_key(record)
        return all(key) and any(
            is_aggregator_source(row.source) and role_key(row) == key
            for url, rows in self._preview.index.urls.items()
            if url != record.url
            for row in rows
        )

    def opportunity_id(self, record: NormalizedOpportunity) -> str | None:
        """The id of the stored row this record matches, or ``None`` if it is new."""
        if self._preview is not None:
            match = self._preview.index.find(record, allow_update=True)
            row = match.record if match is not None else None
        else:
            row = self._find(record)
        return str(row.id) if row is not None and row.id is not None else None

    def hold_for_review(self, record: NormalizedOpportunity) -> bool:
        """Revoke publication for an identified duplicate without merging its fields."""
        self._begin_write()
        row = self._find(record)
        if row is None or not row.is_active:
            return False
        # A secondary record cannot invalidate a decision based on an official source.
        if is_aggregator_source(record.source) and is_official_source(row.source):
            return False
        with self.session.begin_nested():
            row.is_active = False
            row.updated_at = datetime.now(UTC)
            self.session.flush()
        return True

    def _begin_write(self) -> None:
        # SQLite must begin its outer transaction before opening a savepoint.
        connection = self.session.connection()
        if (
            connection.dialect.name == "sqlite"
            and not connection.connection.driver_connection.in_transaction
        ):
            connection.exec_driver_sql("BEGIN")

    def upsert(self, record: NormalizedOpportunity) -> UpsertResult:
        """Create, update or promote by identity; never insert a duplicate."""
        self._begin_write()
        try:
            match = self._identities().find(record, allow_update=True)
            if (
                match is not None
                and match.kind != "fingerprint"
                and match.record.source == record.source
                and not record._verified_at
                and self._unchanged(match.record, record)
            ):
                return "updated"  # nothing to write: skip the savepoint round trips
            with self.session.begin_nested():
                return self._write(record, self._identities().find(record, allow_update=True))
        except IntegrityError:
            # Another writer stored the same identity first. Only this record's savepoint
            # rolled back, so prior rows survive. Re-read the catalogue and decide once more.
            self.reset_index()
            with self.session.begin_nested():
                match = self._identities().find(record, allow_update=True)
                if match is None:
                    raise IngestionError(
                        "persistence_conflict",
                        "Database identity constraints rejected this record.",
                        review=True,
                    ) from None
                result = self._write(record, match)
            return "promoted" if result == "promoted" else "duplicate"
        except Exception:
            self.reset_index()
            raise

    def _write(self, record: NormalizedOpportunity, match) -> UpsertResult:
        """Apply one identity decision inside the caller's savepoint."""
        if match is None:
            row = Opportunity(
                source=record.source,
                source_id=storage_id(record),
                is_active=self.publish and not record._requires_review,
                review_status="pending" if record._requires_review else None,
                review_reason=record._review_reason if record._requires_review else None,
                **_row_values(record),
            )
            self.session.add(row)
            self.session.flush()
            self._remember(row)
            self._observe_alias(row, record.source, row.source_id, record.url, record._verified_at)
            return "created"
        existing = match.record
        if is_official_promotion(record, match):
            self._promote(existing, record)
            return "promoted"
        secondary = match.kind == "fingerprint" or existing.source != record.source
        # A feed other than the official one never rewrites an officially closed posting.
        closed = existing.inactive_reason == "official_closed" and not is_official_source(
            record.source
        )
        if secondary or closed:
            # Scenario A: another source owns the posting. Keep its fields and only
            # remember this feed's identity, so replays keep finding the same row.
            if (
                match.kind != "fingerprint"
                and explicit_id(record)
                and existing.source != record.source
            ):
                self._observe_alias(
                    existing, record.source, record.source_id, record.url, record._verified_at
                )
            if record._requires_review:
                self.hold_for_review(record)
            return "duplicate"  # weak/cross-feed identity never overwrites ownership
        self._identities().forget(existing)
        self._apply(existing, record)
        upgraded = not explicit_id(existing) and record.source_id
        if upgraded:
            existing.source_id = record.source_id
        self.session.flush()
        self._identities().remember(existing)
        if upgraded or record._verified_at:
            self._observe_alias(
                existing, record.source, existing.source_id, record.url, record._verified_at
            )
        return "updated"  # A15 counts matched rows, including unchanged upserts

    def _promote(self, row: Opportunity, record: NormalizedOpportunity) -> None:
        """Scenario B: a verified official record takes over an aggregator's row.

        The UUID, applications and history stay. The aggregator keeps its key as an
        alias, the official identity becomes the owner, and the official fields and
        URL replace the aggregator's copy.
        """
        self._observe_alias(row, row.source, row.source_id, row.url, seen=False)
        self._identities().forget(row)
        self._by_source[row.source].pop(row.source_id, None)
        row.source, row.source_id = record.source, record.source_id
        row.missing_runs = 0  # absence counts belonged to the aggregator's snapshots
        self._apply(row, record)
        self.session.flush()
        self._remember(row)
        self._observe_alias(row, record.source, record.source_id, record.url, record._verified_at)

    def _observe_alias(
        self,
        row: Opportunity,
        source: str,
        source_id: str,
        url: str | None,
        verified_at: datetime | None = None,
        *,
        seen: bool = True,
    ) -> None:
        """Record that ``source`` publishes ``row`` as ``source_id``. Never moves an identity."""
        alias = self.session.get(OpportunitySourceAlias, (source, source_id))
        if alias is None:
            alias = OpportunitySourceAlias(
                source=source, source_id=source_id, opportunity_id=row.id, source_url=url
            )
            self.session.add(alias)
        elif alias.opportunity_id != row.id:
            raise IngestionError(
                "identity_conflict",
                "This source identity already belongs to another opportunity.",
                review=True,
            )
        if seen:
            alias.last_seen_at = datetime.now(UTC)
            alias.source_url = url
        if verified_at is not None:
            alias.verified_at = verified_at
        self.session.flush()
        self._identities().remember_alias(source, source_id, row)

    def record_secondary_identity(self, record: NormalizedOpportunity) -> None:
        """Remember a feed's identity for a posting another source already owns.

        Used when the runner meets the posting twice in one run, so the store never
        sees the second record through ``upsert``.
        """
        if not explicit_id(record):
            return
        self._begin_write()
        try:
            self._record_secondary(record)
        except IntegrityError:
            # Another writer stored the same identity first: check it against theirs.
            self.reset_index()
            self._record_secondary(record)
        except Exception:
            self.reset_index()
            raise

    def _record_secondary(self, record: NormalizedOpportunity) -> None:
        match = self._identities().find(record, allow_update=True)
        if match is None or match.kind == "fingerprint" or match.record.source == record.source:
            return
        with self.session.begin_nested():
            self._observe_alias(
                match.record, record.source, record.source_id, record.url, record._verified_at
            )

    def close_officially(self, posting, verified_at: datetime) -> str | None:
        """Hide a catalogue posting whose official page says applications are closed.

        ``posting`` carries the verified identity (source, source_id, url, title,
        organization). Only a provider-ID or exact-URL match counts. The row and its
        applications stay. An expired deadline keeps its own reason.
        """
        self._begin_write()
        try:
            match = self._identities().find(posting, allow_update=True)
            if match is None or match.kind == "fingerprint":
                return None
            row = match.record
            with self.session.begin_nested():
                if row.inactive_reason != "deadline_expired":
                    row.inactive_reason = "official_closed"
                row.is_active = False
                row.updated_at = datetime.now(UTC)
                self._observe_alias(
                    row, posting.source, posting.source_id, posting.url, verified_at
                )
            return str(row.id)
        except Exception:
            self.reset_index()
            raise

    def preview_closure(self, posting) -> str | None:
        """Dry-run twin of ``close_officially``: which catalogue row would it hide?"""
        assert self._preview is not None
        match = self._preview.index.find(posting, allow_update=True)
        if match is None or match.kind == "fingerprint" or match.record.id is None:
            return None
        return str(match.record.id)

    def _unchanged(self, row: Opportunity, record: NormalizedOpportunity) -> bool:
        """True when an upsert would write nothing (the common case on a rerun)."""
        if any(not _same(getattr(row, k), v) for k, v in _row_values(record).items()):
            return False
        if (row.review_status, row.review_reason) != _review_target(row, record, changed=False):
            return False
        held = record._requires_review and row.review_status != "approved"
        if (held and row.is_active) or self._republishable(row, record):
            return False
        return bool(explicit_id(row)) or not record.source_id

    def _apply(self, row: Opportunity, record: NormalizedOpportunity) -> bool:
        """Copy mutable fields onto ``row``. Returns True when anything changed."""
        changed = False
        values = _row_values(record)
        for field_name, value in values.items():
            previous = getattr(row, field_name)
            same = _same(previous, value)
            if not same:
                setattr(row, field_name, value)
                # Derived columns follow location; filling them is not a posting change
                # (it would send reviewed postings back to the review queue).
                changed = changed or field_name not in DERIVED_PLACE
        expired = row.deadline is not None and utc(row.deadline) < datetime.now(UTC)
        if row.inactive_reason == "official_closed" and is_official_source(record.source):
            if not expired:
                # The official source shows the posting again: lift the closure. The
                # usual review and publication rules decide whether it goes live.
                row.inactive_reason = None
                changed = True
        status, reason = _review_target(row, record, changed=changed)
        # Publication approval applies to the reviewed values, not arbitrary later changes.
        held = record._requires_review and status != "approved"
        if (changed or held) and row.is_active:
            row.is_active = False
            changed = True
        if (row.review_status, row.review_reason) != (status, reason):
            if status == "pending":
                row.reviewed_at = None
            row.review_status, row.review_reason = status, reason
            changed = True
        if self._republishable(row, record):
            row.is_active, row.inactive_reason = True, None
            changed = True
        if changed:
            row.updated_at = datetime.now(UTC)
        return changed

    def withdraw(self, source: str, source_id: str | None) -> bool:
        """Hide a live posting that the current scope rules now reject (publish mode)."""
        if not self.publish or not source_id:
            return False
        self._identities()  # the run's snapshot answers this without another query
        row = self._by_source[source].get(source_id)
        if row is None or row.source != source:
            return False  # ownership moved to the official source
        if not row.is_active or row.review_status == "approved":
            return False  # a reviewer's approval outranks later rule changes
        self._begin_write()
        with self.session.begin_nested():
            row.is_active = False
            row.updated_at = datetime.now(UTC)
            self.session.flush()
        return True

    def _republishable(self, row: Opportunity, record: NormalizedOpportunity) -> bool:
        """Auto-publish a seen, unambiguous posting; never revive an expired one."""
        if not self.publish or row.is_active or row.review_status == "rejected":
            return False
        if record._requires_review and row.review_status != "approved":
            return False
        expired = row.deadline is not None and utc(row.deadline) < datetime.now(UTC)
        return row.inactive_reason in (None, "source_missing") and not expired

    def commit(self) -> None:
        # Rows stay valid after commit, so the run keeps one identity snapshot.
        self.session.commit()

    def rollback(self) -> None:
        self.session.rollback()
        self.reset_index()
