"""Ingestion reporting: per-source counters plus a run summary.

The report is the observable output of every run (A15). Skew detection
(C8) and scheduled alerting (A13) read these counters later, so the
vocabulary here — fetched / accepted / created / updated / duplicates /
rejected / failed — is part of the ingestion contract.
"""

import hashlib
import json
import re
from collections.abc import Callable
from dataclasses import asdict, dataclass, field, replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal
from uuid import uuid4

PersistenceState = Literal["not_persisted", "persisted", "dry_run", "rolled_back"]


class IngestionError(ValueError):
    """A safe, stable diagnostic; never wrap raw exception text or input values."""

    def __init__(self, code: str, message: str, *, review: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.review = review


@dataclass(frozen=True)
class Notice:
    code: str
    message: str
    review: bool = True


def record_notices(value: object) -> tuple[Notice, ...]:
    """Read internal metadata explicitly; model_dump does not serialize it."""
    candidates = (
        value.get("_notices", ())
        if isinstance(value, dict)
        else getattr(value, "_review_notices", ())
    )
    notices = tuple(n for n in candidates if isinstance(n, Notice))
    if getattr(value, "_requires_review", False) and not any(n.review for n in notices):
        notices += (Notice("review_required", "Record explicitly requires publication review."),)
    return notices


def safe_source(source: str) -> str:
    if re.fullmatch(r"[a-z][a-z0-9_.-]{0,63}", source) and not source.startswith(
        ("sb_secret_", "sbp_", "ghp_", "gho_")
    ):
        return source
    return "source-" + hashlib.sha256(source.encode()).hexdigest()[:16]


def record_ref(source: str, identity: str | None) -> str:
    """Link back to an adapter record without leaking IDs, URL queries or payloads."""
    return hashlib.sha256(f"{source}\0{identity or ''}".encode()).hexdigest()[:24]


@dataclass(frozen=True)
class ExtractionEvidence:
    """What C7 (the AI fallback) said about one field of one posting.

    ``status`` is "proposed" when the answer passed every check, "rejected" when
    it did not (``reason`` says which check failed), and "no_proposal" when the
    model found nothing. ``quote`` and ``value`` are only filled for proposals,
    so text the model may have invented never ends up in the report.
    """

    field: str
    method: Literal["ollama"]
    status: Literal["proposed", "rejected", "no_proposal"]
    quote: str | None = None
    value: str | list[int] | list[str] | None = None
    reason: str | None = None


@dataclass(frozen=True)
class RecordIssue:
    source: str
    record_ref: str
    stage: str
    code: str
    message: str
    outcome: Literal["rejected", "review", "failed", "duplicate", "warning", "info"]
    opportunity_id: str | None = None
    persistence: PersistenceState = "not_persisted"
    evidence: ExtractionEvidence | None = None


@dataclass
class SourceReport:
    """Counters for one source adapter in one run."""

    name: str
    fetched: int = 0
    accepted: int = 0
    created: int = 0
    updated: int = 0
    duplicates: int = 0
    rejected: int = 0
    failed: int = 0
    would_create: int = 0
    would_update: int = 0
    review_required: int = 0
    source_failures: int = 0
    seen: int = 0
    missing: int = 0
    inactivated: int = 0
    freshness_skipped: int = 0

    def line(self) -> str:
        parts = [f"fetched={self.fetched}", f"accepted={self.accepted}"]
        if self.would_create or self.would_update:
            parts += [f"would_create={self.would_create}", f"would_update={self.would_update}"]
        parts += [
            f"created={self.created}",
            f"updated={self.updated}",
            f"duplicates={self.duplicates}",
            f"rejected={self.rejected}",
            f"failed={self.failed}",
            f"seen={self.seen}",
            f"missing={self.missing}",
            f"inactivated={self.inactivated}",
        ]
        if self.source_failures:
            parts.append(f"source_failures={self.source_failures}")
        if self.review_required:
            parts.append(f"review_required={self.review_required}")
        return f"{self.name}: " + " ".join(parts)


@dataclass
class IngestionReport:
    """Aggregate result of an ingestion run."""

    sources: dict[str, SourceReport] = field(default_factory=dict)
    failed_sources: list[str] = field(default_factory=list)
    dry_run: bool = False
    issues: list[RecordIssue] = field(default_factory=list)
    run_id: str = field(default_factory=lambda: str(uuid4()))
    started_at: str = field(default_factory=lambda: datetime.now(UTC).isoformat())
    finished_at: str | None = None

    def source(self, name: str) -> SourceReport:
        name = safe_source(name)
        if name not in self.sources:
            self.sources[name] = SourceReport(name=name)
        return self.sources[name]

    def totals(self) -> SourceReport:
        total = SourceReport(name="totals")
        for report in self.sources.values():
            for field_name in (
                "fetched",
                "accepted",
                "created",
                "updated",
                "duplicates",
                "rejected",
                "failed",
                "would_create",
                "would_update",
                "review_required",
                "source_failures",
                "seen",
                "missing",
                "inactivated",
                "freshness_skipped",
            ):
                setattr(total, field_name, getattr(total, field_name) + getattr(report, field_name))
        return total

    def issue(
        self,
        source: str,
        identity: str | None,
        stage: str,
        code: str,
        message: str,
        outcome: Literal["rejected", "review", "failed", "duplicate", "warning", "info"],
        *,
        evidence: ExtractionEvidence | None = None,
    ) -> None:
        self.issues.append(
            RecordIssue(
                safe_source(source),
                record_ref(source, identity),
                stage,
                code,
                message,
                outcome,
                evidence=evidence,
            )
        )

    def to_dict(self) -> dict:
        return {
            "run_id": self.run_id,
            "started_at": self.started_at,
            "finished_at": self.finished_at,
            "dry_run": self.dry_run,
            "sources": {
                name: {
                    **asdict(item),
                    "status": "failed"
                    if item.failed or name in self.failed_sources
                    else "completed",
                }
                for name, item in self.sources.items()
            },
            "totals": asdict(self.totals()),
            "failed_sources": list(self.failed_sources),
            "issues": [
                {
                    key: value
                    for key, value in asdict(item).items()
                    if key != "evidence" or value is not None
                }
                for item in self.issues
            ],
            "review_records": self.review_records(),
            "quality": {
                "missing_critical_fields": sum(
                    issue.code
                    in {
                        "missing_official_url",
                        "invalid_title",
                        "invalid_raw_title",
                        "invalid_raw_identity",
                    }
                    for issue in self.issues
                ),
                "source_health_alerts": sum(issue.stage == "health" for issue in self.issues),
                "official_links_checked": False,
            },
        }

    def export_json(self, path: str | Path) -> Path:
        """Retain a UTF-8 report snapshot; never overwrite an earlier run's evidence."""
        destination = Path(path)
        payload = json.dumps(self.to_dict(), ensure_ascii=False, indent=2) + "\n"
        with destination.open("x", encoding="utf-8") as artifact:
            artifact.write(payload)
        return destination

    def bind_review(
        self,
        source: str,
        identity: str,
        opportunity_id: str | None,
        persistence: PersistenceState,
    ) -> None:
        self._bind_record(
            source, identity, opportunity_id, persistence, lambda i: i.outcome == "review"
        )

    def bind_extraction(
        self,
        source: str,
        identity: str,
        opportunity_id: str | None,
        persistence: PersistenceState,
    ) -> None:
        """Associate report-only evidence with the canonical row's persistence state."""
        self._bind_record(
            source, identity, opportunity_id, persistence, lambda issue: issue.evidence is not None
        )

    def _bind_record(
        self,
        source: str,
        identity: str,
        opportunity_id: str | None,
        persistence: PersistenceState,
        matches: Callable[[RecordIssue], bool],
    ) -> None:
        reference = record_ref(source, identity)
        label = safe_source(source)
        self.issues = [
            replace(issue, opportunity_id=opportunity_id, persistence=persistence)
            if issue.source == label and issue.record_ref == reference and matches(issue)
            else issue
            for issue in self.issues
        ]

    def review_records(self) -> list[dict]:
        """Review queue distinct from ordinary inactive rows; retain the exported report."""
        records = {}
        for issue in self.issues:
            if issue.outcome != "review":
                continue
            key = (issue.source, issue.record_ref)
            item = records.setdefault(
                key,
                {
                    "source": issue.source,
                    "record_ref": issue.record_ref,
                    "opportunity_id": issue.opportunity_id,
                    "persistence": issue.persistence,
                    "codes": [],
                },
            )
            if issue.code not in item["codes"]:
                item["codes"].append(issue.code)
        return list(records.values())

    def render(self) -> str:
        title = "Ingestion dry run completed" if self.dry_run else "Ingestion completed"
        lines = [title, ""]
        for name in sorted(self.sources):
            lines.append(self.sources[name].line())
        lines += ["", "totals: " + self.totals().line().removeprefix("totals: ")]
        if self.failed_sources:
            lines += ["", "failed sources: " + ", ".join(sorted(self.failed_sources))]
        if self.issues:
            lines += ["", "record issues:"]
            lines += [
                f"{i.source}/{i.record_ref}: {i.stage}/{i.code} ({i.outcome}): {i.message}"
                for i in self.issues
            ]
        return "\n".join(lines)
