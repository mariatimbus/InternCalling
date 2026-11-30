"""Preview manually discovered posting URLs against offline official-page fixtures."""

from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from itertools import islice
from urllib.parse import urlsplit

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.orm import Session

from .config import ProviderConfig, load_providers
from .models import RawOpportunity
from .persistence import OpportunityStore
from .report import IngestionError, IngestionReport
from .runner import IngestionRunner
from .sources.base import SourceAdapter
from .sources.careers import CareerPageAdapter, PageEvidence
from .sources.discovery_ats import ATS_SEARCH_HOSTS, ats_posting_policies, is_ats_posting_id
from .sources.employers import Employer, load_employers
from .sources.url_verification import (
    CareerPageFetcher,
    FixtureTransport,
    URLVerificationError,
    is_dns_hostname,
)

MAX_CANDIDATES = 500


class SearchCandidate(BaseModel):
    """Untrusted discovery provenance and a URL to verify, with no posting fields."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    url: str = Field(strict=True, min_length=1, max_length=512)
    query: str | None = Field(default=None, strict=True, max_length=1024)
    source: str = Field(default="manual", strict=True, min_length=1, max_length=100)
    discovered_at: AwareDatetime = Field(default_factory=lambda: datetime.now(UTC))
    employer_hint: str | None = Field(default=None, strict=True, max_length=255)

    @field_validator("url")
    @classmethod
    def clean_url(cls, value: str) -> str:
        if any(not 33 <= ord(char) <= 126 or char == "\\" for char in value):
            raise ValueError("expected an absolute public HTTPS candidate URL")
        parts = urlsplit(value)
        host = parts.hostname
        if (
            parts.scheme != "https"
            or not host
            or not is_dns_hostname(host)
            or parts.netloc.lower() not in {host, f"{host}:443"}
        ):
            raise ValueError("expected credential-free HTTPS on the default port")
        # Keep the path, query and fragment intact for the stricter posting policy.
        suffix = value[value.index("://") + 3 + len(parts.netloc) :]
        return f"https://{host}{suffix}"

    @field_validator("discovered_at", mode="before")
    @classmethod
    def timestamp_input(cls, value: object) -> object:
        if not isinstance(value, (str, datetime)) or (isinstance(value, str) and "T" not in value):
            raise ValueError("expected a timezone-aware ISO timestamp")
        return value

    @field_validator("discovered_at")
    @classmethod
    def utc_timestamp(cls, value: datetime) -> datetime:
        return value.astimezone(UTC)


@dataclass(frozen=True)
class DiscoveryIssue:
    row: int | None
    code: str


@dataclass(frozen=True)
class DiscoveryReport:
    ingestion: IngestionReport
    issues: tuple[DiscoveryIssue, ...]
    candidates_received: int = 0

    def to_dict(self) -> dict:
        """The C3 dry-run report plus the candidate routing results, for coverage reports."""
        return {
            **self.ingestion.to_dict(),
            "discovery": {
                "candidates_received": self.candidates_received,
                "issues": [{"row": issue.row, "code": issue.code} for issue in self.issues],
            },
        }


class _SearchPostingAdapter(SourceAdapter):
    """Feed a partial set of verified posting pages through C3 under the official source."""

    # The runner still requires evidence on every emitted record.
    verified_pages_only = True
    live = False  # set when a reader uses the supervised live pilot

    def __init__(self, name: str, issues: list[DiscoveryIssue]):
        self.source_name = name
        self.issues = issues
        self.postings: list[tuple[int, str, CareerPageAdapter]] = []
        self.page_evidence: list[PageEvidence] = []

    def fetch(self) -> Iterator[RawOpportunity]:
        self.page_evidence[:] = [
            PageEvidence(
                None,
                "search_observations_partial",
                "Search provides secondary discovery only, with no posting fields or "
                "complete source inventory.",
            )
        ]
        incomplete = False
        for row, url, reader in self.postings:
            try:
                record = reader.read_posting(
                    url, official_source=self.source_name, evidence=self.page_evidence
                )
            except (ValueError, RecursionError, OSError):
                self.issues.append(DiscoveryIssue(row, "fetch_or_verification_failed"))
                incomplete = True
                continue
            if record is not None:
                yield record
        if incomplete:
            raise IngestionError(
                "search_verification_incomplete",
                "One or more search candidates could not be fetched and verified.",
            )

    def parse_record(self, raw: dict) -> RawOpportunity:
        raise ValueError("search candidates must come from a verified page fetch")


def _approved_readers(
    career_sources: Iterable[CareerPageAdapter],
    ats_transport: FixtureTransport | None,
    employers: Iterable[Employer] | None,
    providers: ProviderConfig | None,
) -> dict[str, list[tuple[str, CareerPageAdapter]]]:
    readers = defaultdict(list)
    for source in career_sources:
        if type(source) is not CareerPageAdapter:
            raise TypeError("discovery requires offline career-page adapters")
        host = source.fetcher.policy.hostname
        if host not in ATS_SEARCH_HOSTS:
            readers[host].append((source.source_name, source))
    if ats_transport is not None:
        registry = load_employers() if employers is None else employers
        for employer, policy in ats_posting_policies(registry, providers or load_providers()):
            fetcher = CareerPageFetcher(policy, ats_transport)
            reader = CareerPageAdapter(employer.identifier.lower(), employer.name, fetcher)
            readers[policy.hostname].append((employer.source_name, reader))
    return readers


def _matching_readers(url: str, readers: dict) -> list[tuple[str, CareerPageAdapter, str]]:
    matches = []
    hostname = urlsplit(url).hostname
    for source, reader in readers.get(hostname, ()):
        policy = reader.fetcher.policy
        try:
            approved_url = policy.posting_url(url)
        except URLVerificationError:
            continue
        if hostname in ATS_SEARCH_HOSTS and not is_ats_posting_id(
            source, policy.posting_id(approved_url)
        ):
            continue
        matches.append((source, reader, approved_url))
    return matches


def run_discovery(
    session: Session,
    candidates: Iterable[SearchCandidate],
    *,
    career_sources: Iterable[CareerPageAdapter] = (),
    ats_transport: FixtureTransport | None = None,
    employers: Iterable[Employer] | None = None,
    providers: ProviderConfig | None = None,
    baseline_sources: Iterable[SourceAdapter] = (),
) -> DiscoveryReport:
    """Route a bounded candidate batch to approved readers and preview C3 offline.

    ``baseline_sources`` (ordinary C4/C5 adapters) run first in the same dry run.
    A candidate that repeats one of their postings then counts as a duplicate, not
    as a new opportunity, which keeps a baseline comparison honest.
    """
    bind = session.get_bind()
    if bind.dialect.name != "sqlite":
        raise ValueError("the discovery pilot requires a local SQLite session")
    batch = list(islice(candidates, MAX_CANDIDATES + 1))
    if len(batch) > MAX_CANDIDATES:
        raise ValueError("too many discovery candidates")

    readers = _approved_readers(career_sources, ats_transport, employers, providers)
    issues: list[DiscoveryIssue] = []
    adapters: dict[str, _SearchPostingAdapter] = {}
    seen = set()
    for row, candidate in enumerate(batch, start=1):
        if type(candidate) is not SearchCandidate:
            issues.append(DiscoveryIssue(row, "invalid_candidate"))
            continue
        try:
            matches = _matching_readers(candidate.url, readers)
        except (ValueError, TypeError):
            issues.append(DiscoveryIssue(row, "invalid_candidate"))
            continue
        if len(matches) != 1:
            code = "ambiguous_policy" if matches else "unapproved_url"
            issues.append(DiscoveryIssue(row, code))
            continue
        source, reader, url = matches[0]
        if url in seen:
            issues.append(DiscoveryIssue(row, "duplicate_candidate"))
            continue
        seen.add(url)
        if source not in adapters:
            adapters[source] = _SearchPostingAdapter(source, issues)
        adapters[source].postings.append((row, url, reader))
        adapters[source].live = adapters[source].live or reader.live

    runner = IngestionRunner(OpportunityStore(session), dry_run=True, track_freshness=True)
    ingestion = runner.run([*baseline_sources, *adapters.values()])
    ordered_issues = tuple(sorted(issues, key=lambda issue: issue.row or 0))
    return DiscoveryReport(ingestion, ordered_issues, candidates_received=len(batch))
