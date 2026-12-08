"""A15 orchestration with C3 stages: cleanup/normalize -> scope -> validate -> dedupe.

Existing injectable callable signatures, counters and dry-run behavior are retained.
Review records are inactive; records without a usable official URL remain in the report.
"""

from collections.abc import Callable, Iterable
from datetime import UTC, datetime
from json import JSONDecodeError
from urllib.error import HTTPError, URLError

from pydantic import ValidationError

from .ai_extract import AIExtraction, ExtractionRun
from .dedupe import Deduplicator, is_official_promotion
from .freshness import FreshnessTracker
from .models import RawOpportunity
from .normalize import clean_company, clean_text
from .normalize import normalize as default_normalize
from .official_coverage import covered_by_official_source
from .persistence import NormalizedOpportunity, OpportunityStore
from .report import IngestionError, IngestionReport, Notice, record_notices, safe_source
from .scope import assess_scope
from .sources.base import SourceAdapter
from .sources.careers import (
    CAREER_SOURCE_PREFIX,
    has_verified_career_page,
    is_career_page_record,
)
from .validate import validate as validate_record
from .validate import validation_error

Normalizer = Callable[[RawOpportunity], object]
Dedupe = Callable[[NormalizedOpportunity], bool]
Validate = Callable[[object], NormalizedOpportunity]


class IngestionRunner:
    """Runs every source through the pipeline and collects one report.

    For each posting: fetch → normalize → scope → validate → dedupe → save (or, in a
    dry run, only predict what would be saved). One failing source is reported and
    the next source still runs.
    """

    def __init__(
        self,
        store: OpportunityStore,
        *,
        normalizer: Normalizer = default_normalize,
        validate: Validate = validate_record,
        dedupe: Dedupe | None = None,
        dry_run: bool = False,
        track_freshness: bool = False,
        allow_page_writes: bool = False,
        ai_extraction: AIExtraction | None = None,
    ) -> None:
        self.store = store
        self.ai_extraction = ai_extraction
        # Career pages and search results are dry-run only. No command sets this:
        # writing page results (including official closures) needs its own approval.
        self.allow_page_writes = allow_page_writes
        self.normalizer = normalizer
        self.validate = validate
        self.dedupe = dedupe
        self.dry_run = dry_run
        self.freshness = FreshnessTracker(store.session) if track_freshness else None

    def run(self, adapters: Iterable[SourceAdapter]) -> IngestionReport:
        """Process all sources in order and return the run report.

        Deduplication state is fresh for every run, so nothing from a previous run can
        mark a posting as already seen.
        """
        report = IngestionReport(dry_run=self.dry_run)
        extraction = ExtractionRun(self.ai_extraction) if self.ai_extraction else None
        seen = Deduplicator()  # never retain a batch's seen state for the next run
        if self.dry_run:
            self.store.begin_preview()
        try:
            for adapter in adapters:
                self._run_adapter(adapter, report, seen, extraction)
            report.finished_at = datetime.now(UTC).isoformat()
            return report
        finally:
            if self.dry_run:
                self.store.end_preview()

    def _record_closure(self, name: str, closed, report: IngestionReport) -> None:
        """Match a verified official closure to the catalogue; write it only in apply mode."""
        try:
            if self.dry_run:
                row_id = self.store.preview_closure(closed)
                code, outcome, persistence = (
                    "official_closure_would_inactivate",
                    "review",
                    "dry_run",
                )
            else:
                row_id = self.store.close_officially(closed, closed.verified_at)
                code, outcome, persistence = "official_closure_recorded", "info", "persisted"
        except IngestionError as exc:
            report.issue(name, closed.source_id, "freshness", exc.code, exc.message, "review")
            return
        if row_id is None:
            return  # the closed posting is not in the catalogue: nothing to hide
        report.issue(
            name,
            closed.source_id,
            "freshness",
            code,
            "Official page says applications are closed for this catalogue posting.",
            outcome,
        )
        report.bind_review(name, closed.source_id, row_id, persistence)

    def _run_adapter(
        self,
        adapter: SourceAdapter,
        report: IngestionReport,
        seen: Deduplicator,
        extraction: ExtractionRun | None,
    ) -> None:
        name = adapter.source_name
        source = report.source(name)
        # Career pages and search results: verified official pages, but never a
        # complete list of what the employer publishes.
        page_source = getattr(adapter, "verified_pages_only", False) or name.startswith(
            CAREER_SOURCE_PREFIX
        )
        if page_source and self.freshness is not None:
            # Listing samples and search results cannot establish an absent posting.
            source.freshness_skipped += 1
        official_source = page_source or getattr(adapter, "official_postings", False)
        european = bool(getattr(adapter, "european_source", False))
        pending: list[tuple[NormalizedOpportunity, str]] = []
        created_before, updated_before = source.created, source.updated

        def fetch_failed(exc: Exception):
            source.source_failures += 1
            code = "fetch_failed"
            reason = "Source fetch or parsing failed; later sources will still run."
            if isinstance(exc, TimeoutError) or (
                isinstance(exc, URLError) and isinstance(exc.reason, TimeoutError)
            ):
                reason = "Source request timed out; later sources will still run."
            elif isinstance(exc, HTTPError):
                reason = "Source returned an HTTP error; later sources will still run."
            elif isinstance(exc, JSONDecodeError):
                reason = "Source returned invalid JSON; later sources will still run."
            elif page_source and isinstance(exc, IngestionError):
                code, reason = exc.code, exc.message
            label = safe_source(name)
            if label not in report.failed_sources:
                report.failed_sources.append(label)
            report.issue(
                name,
                None,
                "fetch",
                code,
                reason,
                "failed",
            )

        # Live pilot pages are always a dry run, whatever the page-write switch says.
        live = getattr(adapter, "live", False)
        if page_source and not self.dry_run and (live or not self.allow_page_writes):
            fetch_failed(
                IngestionError("career_dry_run_required", "Career pilot requires dry-run.")
            )
            return

        try:
            iterator = iter(adapter.fetch())
        except Exception as exc:
            fetch_failed(exc)
            return
        observations = []
        number = 0
        while True:
            try:
                raw = next(iterator)
            except StopIteration:
                break
            except Exception as exc:
                fetch_failed(exc)
                break
            number += 1
            source.fetched += 1
            identity = f"row:{number}"
            if isinstance(raw, RawOpportunity):
                identity = raw.source_id or raw.source_url or identity
            elif isinstance(raw, dict):
                candidate = raw.get("source_id") or raw.get("source_url")
                if isinstance(candidate, str):
                    identity = candidate
            stage = "raw"
            reviewed = False
            notices: list[Notice] = []
            review_reasons: list[str] = []

            def mark_review():
                nonlocal reviewed
                if not reviewed:
                    source.review_required += 1
                    reviewed = True

            def add_notices(value, row_notices, row_identity, mark=mark_review):
                for notice in record_notices(value):
                    if notice in row_notices:
                        continue
                    row_notices.append(notice)
                    if notice.review:
                        mark()
                    report.issue(
                        name,
                        row_identity,
                        "normalize",
                        notice.code,
                        notice.message,
                        "review" if notice.review else "warning",
                    )

            def report_promotion(row_identity):
                report.issue(
                    name,
                    row_identity,
                    "persistence",
                    "official_source_promoted",
                    "Verified official posting takes over the aggregator's row. Its UUID, "
                    "applications and the aggregator's identity are kept.",
                    "info",
                )

            def bind_saved_review(record, needs_review, row_identity, *, hold=False):
                if not needs_review:
                    return
                if hold and not self.dry_run and self.store.hold_for_review(record):
                    pending.append((record, row_identity))
                row_id = self.store.opportunity_id(record)
                report.bind_review(
                    name,
                    row_identity,
                    row_id,
                    "dry_run" if self.dry_run else "persisted" if row_id else "not_persisted",
                )

            try:
                if not isinstance(raw, RawOpportunity):
                    raw = RawOpportunity.model_validate(raw)
                if (
                    page_source
                    or raw.source.startswith(CAREER_SOURCE_PREFIX)
                    or is_career_page_record(raw)
                ):
                    if not page_source or raw.source != name or not has_verified_career_page(raw):
                        raise IngestionError(
                            "career_verification_required",
                            "Career record needs evidence from its verified page.",
                        )
                elif raw.source == name:
                    observations.append((raw.source_id, raw.source_url))
                stage = "normalize"
                prepared = self.normalizer(raw)
                if isinstance(prepared, NormalizedOpportunity):
                    fields = prepared.model_dump()
                elif isinstance(prepared, dict):
                    fields = prepared
                else:
                    raise IngestionError(
                        "invalid_record", "Normalizer returned an unsupported record shape."
                    )
                if not isinstance(fields.get("title"), str):
                    raise IngestionError("invalid_title", "A nonblank title is required.")
                stage = "scope"
                decision = assess_scope(
                    clean_text(fields["title"]),
                    fields.get("description"),
                    clean_text(fields.get("location")),
                    european_source=european,
                )
                if not decision.accepted and not decision.requires_review:
                    source.rejected += 1
                    report.issue(name, identity, stage, decision.code, decision.reason, "rejected")
                    if not self.dry_run:
                        self.store.withdraw(name, raw.source_id)
                    continue
                # The company's own feed wins over an aggregator's copy of its posting.
                if covered_by_official_source(name, clean_text(fields.get("organization"))):
                    source.rejected += 1
                    report.issue(
                        name,
                        identity,
                        stage,
                        "covered_by_official_source",
                        "We read this company's own job board; the official copy is used.",
                        "rejected",
                    )
                    if not self.dry_run:
                        self.store.withdraw(name, raw.source_id)
                    continue
                source.accepted += 1
                if decision.requires_review:
                    mark_review()
                    review_reasons.append(decision.reason)
                    report.issue(name, identity, stage, decision.code, decision.reason, "review")
                add_notices(prepared, notices, identity)
                if self.normalizer is not default_normalize:
                    # Hooks may rebuild models or mappings. Source ambiguity cannot
                    # disappear merely because they drop internal metadata.
                    add_notices(default_normalize(raw), notices, identity)
                stage = "validate"
                normalized = validate_record(self.validate(prepared))
                if page_source:
                    normalized._verified_at = raw.fetched_at  # when the official page was read
                add_notices(normalized, notices, identity)
                if normalized.source != name:
                    raise IngestionError(
                        "source_mismatch", "Record source differs from its registered adapter."
                    )
                if page_source and (
                    not has_verified_career_page(raw)
                    or normalized.source_id != raw.source_id
                    or normalized.url != raw.source_url
                    # The normalizer itself rewrites legal forms ("gmbh" -> "GmbH"); only a
                    # different company counts as a changed identity.
                    or normalized.organization != clean_company(raw.organization)
                ):
                    raise IngestionError(
                        "career_identity_changed", "Career record changed its verified identity."
                    )
                # Scope must cover the actual validated values, not just the input
                # to a hook that can legitimately transform them.
                stage = "scope"
                final_scope = assess_scope(
                    normalized.title,
                    normalized.description,
                    normalized.location,
                    european_source=european,
                )
                if not final_scope.accepted and not final_scope.requires_review:
                    source.accepted -= 1
                    source.rejected += 1
                    report.issue(
                        name, identity, stage, final_scope.code, final_scope.reason, "rejected"
                    )
                    continue
                if final_scope.requires_review:
                    mark_review()
                    review_reasons.append(final_scope.reason)
                    if not decision.requires_review or decision.reason != final_scope.reason:
                        report.issue(
                            name, identity, stage, final_scope.code, final_scope.reason, "review"
                        )
                normalized._requires_review = reviewed
                normalized._review_notices = tuple(notices)
                review_reasons += [notice.message for notice in notices if notice.review]
                # Shown to the reviewer; the scope and notice texts are fixed, never source data.
                normalized._review_reason = "; ".join(dict.fromkeys(review_reasons))[:500] or None
                stage = "dedupe"
                match = seen.find(normalized)
                promoted_from = None
                if is_official_promotion(normalized, match):
                    # The official record takes over the aggregator's row in the store.
                    promoted_from, match = match.record, None
                if match is not None:
                    secondary = match.kind != "fingerprint" and match.record.source != name
                    if secondary and not self.dry_run:
                        self.store.record_secondary_identity(normalized)
                    bind_saved_review(normalized, reviewed, identity, hold=True)
                    source.duplicates += 1
                    report.issue(
                        name,
                        identity,
                        stage,
                        f"duplicate_{match.kind}",
                        "Record repeats an identity already processed in this run.",
                        "duplicate",
                    )
                    continue
                callback_duplicate = False
                if self.dedupe is not None:
                    before = normalized.model_dump()
                    callback_duplicate = self.dedupe(normalized)
                    if normalized.model_dump() != before:
                        raise IngestionError(
                            "dedupe_mutated_record",
                            "Deduplicator must not modify validated fields.",
                        )
                if callback_duplicate:
                    bind_saved_review(normalized, reviewed, identity, hold=True)
                    source.duplicates += 1
                    report.issue(
                        name,
                        identity,
                        stage,
                        "duplicate_callback",
                        "Injected deduplicator identified a repeated record.",
                        "duplicate",
                    )
                    continue
                # A callback cannot clear metadata accumulated from the source.
                normalized._requires_review = reviewed
                normalized._review_notices = tuple(notices)
                stage = "persistence"
                if self.dry_run:
                    if page_source and self.store.has_possible_aggregator_duplicate(normalized):
                        mark_review()
                        report.issue(
                            name,
                            identity,
                            "dedupe",
                            "possible_aggregator_duplicate",
                            "An aggregator row shares employer, title and location. Review the "
                            "provenance before linking the postings.",
                            "review",
                        )
                        continue
                    prediction = self.store.preview(normalized)
                    duplicate = prediction == "duplicate"
                    if prediction == "create":
                        source.would_create += 1
                        if page_source:
                            # Lets the pilot list the verified postings that would be new.
                            report.issue(
                                name,
                                identity,
                                stage,
                                "verified_posting_new",
                                "Verified official posting is not in the catalogue yet.",
                                "info",
                            )
                    elif prediction in ("update", "promoted"):
                        source.would_update += 1
                        if prediction == "promoted":
                            report_promotion(identity)
                    else:
                        source.duplicates += 1
                        report.issue(
                            name,
                            identity,
                            stage,
                            "duplicate_stored_identity",
                            "Stored weak/cross-source identity retained; fields were not merged.",
                            "duplicate",
                        )
                else:
                    result = self.store.upsert(normalized)
                    duplicate = result == "duplicate"
                    if result == "created":
                        source.created += 1
                        pending.append((normalized, identity))
                    elif result in ("updated", "promoted"):
                        source.updated += 1
                        pending.append((normalized, identity))
                        if result == "promoted":
                            report_promotion(identity)
                    elif result == "duplicate":
                        if reviewed:
                            pending.append((normalized, identity))
                        source.duplicates += 1
                        report.issue(
                            name,
                            identity,
                            stage,
                            "duplicate_stored_identity",
                            "Stored weak/cross-source identity retained; fields were not merged.",
                            "duplicate",
                        )
                    else:
                        raise IngestionError(
                            "invalid_store_result", "Store returned an unsupported outcome."
                        )
                bind_saved_review(normalized, reviewed, identity)
                if promoted_from is not None:
                    seen.forget(promoted_from)
                seen.remember(normalized)
                if extraction is not None and official_source and not duplicate:
                    self._inspect_extraction(extraction, raw, normalized, report, identity)
            except IngestionError as exc:
                if exc.review:
                    mark_review()
                else:
                    source.failed += 1
                report.issue(
                    name,
                    identity,
                    stage,
                    exc.code,
                    exc.message,
                    "review" if exc.review else "failed",
                )
            except ValidationError as exc:
                source.failed += 1
                error = validation_error(exc, raw=stage == "raw")
                report.issue(name, identity, stage, error.code, error.message, "failed")
            except Exception:
                source.failed += 1
                self.store.reset_index()
                report.issue(
                    name,
                    identity,
                    stage,
                    f"{stage}_failed",
                    "Record processing failed; input and exception details are omitted.",
                    "failed",
                )
        if page_source:
            for item in getattr(adapter, "page_evidence", ()):
                report.issue(
                    name, item.identity, "freshness", item.code, item.message, item.outcome
                )
                if item.closed is not None:
                    self._record_closure(name, item.closed, report)

        if not self.dry_run:
            try:
                self.store.commit()
            except Exception:
                self.store.rollback()
                source.created, source.updated = created_before, updated_before
                source.failed += len(pending)
                source.source_failures += 1
                label = safe_source(name)
                if label not in report.failed_sources:
                    report.failed_sources.append(label)
                for _record, original_identity in pending:
                    report.bind_review(name, original_identity, None, "rolled_back")
                    if extraction is not None:
                        report.bind_extraction(name, original_identity, None, "rolled_back")
                    report.issue(
                        name,
                        original_identity,
                        "commit",
                        "source_commit_failed",
                        "Source transaction rolled back; this record was not saved.",
                        "failed",
                    )
                # Failed source writes must not suppress a later source's valid records.
                for record, _ in pending:
                    seen.forget(record)

        if self.freshness is not None and not page_source:
            previous_freshness = (source.seen, source.missing, source.inactivated)
            try:
                self.freshness.assess(
                    name,
                    observations,
                    source,
                    report,
                    dry_run=self.dry_run,
                    european_source=european,
                    complete_listing=getattr(adapter, "complete_listing", True),
                )
            except Exception:
                self.store.rollback()
                source.seen, source.missing, source.inactivated = previous_freshness
                source.freshness_skipped += 1
                source.source_failures += 1
                label = safe_source(name)
                if label not in report.failed_sources:
                    report.failed_sources.append(label)
                report.issue(
                    name,
                    None,
                    "freshness",
                    "freshness_failed",
                    "Freshness transaction failed; no expiry changes committed.",
                    "failed",
                )

    def _inspect_extraction(
        self,
        extraction: ExtractionRun,
        raw: RawOpportunity,
        record: NormalizedOpportunity,
        report: IngestionReport,
        identity: str,
    ) -> None:
        # Optional report enrichment cannot affect a canonical ingest or source health.
        first_issue = len(report.issues)
        try:
            extraction.inspect(raw, record, report, identity)
            if any(issue.evidence is not None for issue in report.issues[first_issue:]):
                row_id = self.store.opportunity_id(record)
                report.bind_extraction(
                    record.source,
                    identity,
                    row_id,
                    "dry_run" if self.dry_run else "persisted" if row_id else "not_persisted",
                )
        except Exception:
            report.issue(
                record.source,
                identity,
                "ai_extract",
                "ai_extraction_failed",
                "Optional AI extraction could not complete.",
                "info",
            )
