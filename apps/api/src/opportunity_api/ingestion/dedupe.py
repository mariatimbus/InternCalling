"""Conservative identity matching, shared by within-run dedupe and persistence."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from urllib.parse import parse_qsl, urlsplit, urlunsplit

from opportunity_api.models import Opportunity

from .normalize import canonical_url, clean_text
from .report import IngestionError

# Only known language selectors may differ when considering a weak fingerprint.
LANGUAGE_PARAMS = frozenset({"lang", "language", "locale"})
_OFFICIAL_FAMILIES = {"ashby", "careers", "greenhouse", "lever", "smartrecruiters"}


def is_aggregator_source(source: str) -> bool:
    """True for job boards that republish other employers' postings (Arbeitnow)."""
    return source.startswith("arbeitnow.")


def is_official_source(source: str) -> bool:
    """True for an employer's own job board, named like ``greenhouse.stripe``."""
    family, _, employer = source.partition(".")
    return bool(employer) and family in _OFFICIAL_FAMILIES


def storage_id(record: Any) -> str:
    """The id a row is stored under: the source's own job id, or a hash of its URL.

    Some sources publish no id; hashing the (already cleaned) URL gives the same
    posting the same id on every run, which keeps re-runs free of duplicates.
    """
    return record.source_id or "urlhash:" + hashlib.sha256(record.url.encode()).hexdigest()


def explicit_id(record: Any) -> str | None:
    """The source's own job id, or ``None`` when the stored id was generated from the URL.

    Generated ids are not evidence of identity, so matching never relies on them.
    """
    value = record.source_id
    generated = (
        isinstance(record, Opportunity)
        and value == "urlhash:" + hashlib.sha256(record.url.encode()).hexdigest()
    )
    return value if value and not generated else None


def utc(value: datetime) -> datetime:
    """Return ``value`` in UTC, treating a timestamp without timezone as UTC."""
    # SQLite drops timezone metadata for stored timestamps; source input does not use this rule.
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def conservative_fingerprint(record: Any) -> str | None:
    """A last-resort identity for postings without a job id, or ``None``.

    It needs organization, title, location and deadline, and a URL without its own job
    id, query or fragment. Two postings merge only when all of these match, so
    similar but different jobs are never collapsed into one.
    """
    if not all((record.organization, record.title, record.location, record.deadline)):
        return None
    parts = urlsplit(record.url)
    # Different explicit identifiers inside URLs must not be merged by a weak fingerprint.
    if re.search(
        r"/(?:jobs?|positions?|requisitions?|postings?|openings?|vacancies)/[^/]+",
        parts.path,
        re.I,
    ):
        return None
    if (
        any(
            k.lower() not in LANGUAGE_PARAMS
            for k, _ in parse_qsl(parts.query, keep_blank_values=True)
        )
        or parts.fragment
    ):
        return None
    values = [
        clean_text(s).casefold() for s in (record.organization, record.title, record.location)
    ]
    values += [utc(record.deadline).isoformat(), str(record.opportunity_type)]
    # Any different authority/path is a distinct URL identity, including opaque
    # slugs, numeric IDs and UUIDs in arbitrary path layouts. No provider guesses.
    # Only known language query selectors may vary in this weak fallback.
    values.append(urlunsplit((parts.scheme, parts.netloc, parts.path, "", "")))
    return hashlib.sha256(json.dumps(values, ensure_ascii=False).encode()).hexdigest()


@dataclass(frozen=True)
class IdentityMatch:
    """How an incoming record matched a known one, and which.

    ``kind`` is ``provider_id``, ``url`` or ``fingerprint``, from strongest to weakest.
    """

    kind: str
    record: Any


def is_official_promotion(record: Any, match: IdentityMatch | None) -> bool:
    """True when an official record proves it is the same posting as an aggregator row.

    Only strong evidence counts: the same provider identity (through an alias) or the
    exact canonical URL. A weak fingerprint or similar text never promotes a row.
    """
    return (
        match is not None
        and match.kind in ("provider_id", "url")
        and is_official_source(record.source)
        and explicit_id(record) is not None
        and is_aggregator_source(match.record.source)
    )


class Deduplicator:
    """A fresh instance per run. Matching never mutates an opportunity."""

    def __init__(self) -> None:
        self.providers: dict[tuple[str, str], Any] = {}
        # Other feeds' identities for a row (source aliases). Kept apart so that
        # forgetting and re-remembering an updated row does not drop them.
        self.aliases: dict[tuple[str, str], Any] = {}
        self.urls: dict[str, list[Any]] = {}
        self.fingerprints: dict[str, list[Any]] = {}

    def remember_alias(self, source: str, source_id: str, record: Any) -> None:
        """Record that another feed's ``(source, id)`` refers to this same row."""
        self.aliases[(source, source_id)] = record

    def replace(self, old: Any, new: Any) -> None:
        """Swap a row for its updated copy, keeping the aliases that point at it."""
        self.forget(old)
        self.remember(new)
        for key, value in self.aliases.items():
            if value is old:
                self.aliases[key] = new

    def remember(self, record: Any) -> None:
        """Index a row by its job id, canonical URL and, without a job id, its fingerprint."""
        if key := explicit_id(record):
            self.providers[(record.source, key)] = record
        try:
            url = canonical_url(record.url)
        except ValueError:
            return  # legacy invalid URLs cannot establish an official URL identity
        self.urls.setdefault(url, []).append(record)
        if not explicit_id(record) and (key := conservative_fingerprint(record)):
            self.fingerprints.setdefault(key, []).append(record)

    def forget(self, record: Any) -> None:
        """Remove a row from every index (its aliases are kept, see ``replace``)."""
        for key, value in list(self.providers.items()):
            if value is record:
                del self.providers[key]
        for index in (self.urls, self.fingerprints):
            for key, values in list(index.items()):
                index[key] = [value for value in values if value is not record]
                if not index[key]:
                    del index[key]

    def find(self, record: Any, *, allow_update: bool = False) -> IdentityMatch | None:
        """Find the known row this record is the same posting as, or ``None``.

        Evidence is tried from strongest to weakest: the source's job id, then the
        canonical URL, then the conservative fingerprint. When two kinds of evidence
        point at different rows the record is not merged: an ``identity_conflict`` sends
        it to manual review instead. ``allow_update`` lets a stored row change its URL
        or text when the same source updates it.
        """
        key = explicit_id(record)
        primary = None
        if key:
            primary = self.providers.get((record.source, key)) or self.aliases.get(
                (record.source, key)
            )
        url = canonical_url(record.url)
        urls = self.urls.get(url, [])
        if primary is not None:
            if any(other is not primary for other in urls):
                raise IngestionError(
                    "identity_conflict", "Provider ID and URL identify different rows.", review=True
                )
            if not allow_update and canonical_url(primary.url) != url:
                raise IngestionError(
                    "identity_conflict",
                    "Repeated provider ID has contradictory URLs in this batch.",
                    review=True,
                )
            return IdentityMatch("provider_id", primary)
        if len(urls) > 1:
            raise IngestionError(
                "identity_conflict", "Several stored rows share this canonical URL.", review=True
            )
        if urls:
            other = urls[0]
            if (
                key
                and explicit_id(other)
                and record.source == other.source
                and key != explicit_id(other)
            ):
                raise IngestionError(
                    "identity_conflict",
                    "Different explicit IDs from one provider share a URL.",
                    review=True,
                )
            if (not allow_update or record.source != other.source) and (
                (clean_text(record.title) or "").casefold()
                != (clean_text(other.title) or "").casefold()
                or (clean_text(record.organization) or "").casefold()
                != (clean_text(other.organization) or "").casefold()
            ):
                raise IngestionError(
                    "identity_conflict",
                    "Shared URL has contradictory organization or role text.",
                    review=True,
                )
            return IdentityMatch("url", other)
        if not key and (fingerprint := conservative_fingerprint(record)):
            matches = self.fingerprints.get(fingerprint, [])
            if len(matches) > 1:
                raise IngestionError(
                    "identity_conflict", "A weak fingerprint matches multiple rows.", review=True
                )
            if matches:
                return IdentityMatch("fingerprint", matches[0])
        return None

    def __call__(self, record: Any) -> bool:
        """Within one run: ``True`` if the record was already seen, otherwise remember it."""
        if self.find(record) is not None:
            return True
        self.remember(record)
        return False
