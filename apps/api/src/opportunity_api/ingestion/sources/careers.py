"""Discover individual JobPosting pages for one approved employer."""

import re
import ssl
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from html.parser import HTMLParser
from typing import Literal
from urllib.error import HTTPError, URLError

from pydantic import PrivateAttr

from ..countries import country_name
from ..full_text import job_postings
from ..models import RawOpportunity
from ..normalize import clean_text, parse_deadline
from ..report import IngestionError
from .ats import published
from .base import SourceAdapter
from .live_transport import BudgetExhausted
from .url_verification import CareerPageFetcher, PageFetchError, VerifiedPage

CAREER_SOURCE_PREFIX = "careers."
# The one query a canonical link may carry: a single language selector, as C3's
# dedupe already treats it. It is dropped only to compare identities; pages are
# never fetched with a query.
_LANGUAGE_QUERY = re.compile(r"(?:lang|language|locale)=[a-z]{2}(?:[-_][A-Z]{2})?")


def _without_language(link: object) -> object:
    """Remove one well-formed language selector from a declared posting link."""
    if not isinstance(link, str) or "?" not in link:
        return link
    base, _, query = link.partition("?")
    if not _LANGUAGE_QUERY.fullmatch(query):
        raise ValueError("posting link carries an unsupported query")
    return base


@dataclass(frozen=True)
class ClosedPosting:
    """The verified identity of a posting whose official page says it is closed."""

    source: str
    source_id: str
    url: str
    title: str | None
    organization: str
    verified_at: datetime


@dataclass(frozen=True)
class PageEvidence:
    """An observation from an incomplete set of official pages.

    Only ``closed`` can change the catalogue, and only through the runner.
    """

    identity: str | None
    code: str
    message: str
    outcome: Literal["info", "warning", "review"] = "info"
    closed: ClosedPosting | None = None


def _page_failure(identity: str | None, error: Exception) -> PageEvidence:
    """Convert fetch or verification failures into fixed, safe diagnostics.

    None of these change an opportunity. They tell a reviewer how much to trust
    the observation:

    * HTTP 404/410: the official page is gone. Review it, but do not treat it as
      proof of closure.
    * HTTP 403/429: access was refused or rate-limited. The observation failed.
    * Timeouts, 5xx and network errors: temporary. Try again in a later run.
    * TLS failures, malformed or ambiguous content: the page cannot be trusted.
    """
    if isinstance(error, BudgetExhausted):
        return PageEvidence(
            identity, "live_budget_exhausted", "Pilot budget used up; page not fetched.", "warning"
        )
    if isinstance(error, (PageFetchError, HTTPError)):
        status = error.http_status if isinstance(error, PageFetchError) else error.code
        if status in {404, 410}:
            return PageEvidence(
                identity,
                f"official_http_{status}",
                f"Approved page returned HTTP {status}. It may be withdrawn; closure is "
                "not confirmed.",
                "review",
            )
        if status in {403, 429}:
            return PageEvidence(
                identity,
                f"official_http_{status}",
                f"Approved endpoint refused or limited access (HTTP {status}). Posting "
                "status remains unknown.",
                "warning",
            )
        if status in {500, 502, 503, 504}:
            return PageEvidence(
                identity, "official_network_failure", "Temporary server failure.", "warning"
            )
    cause = error.reason if isinstance(error, URLError) else error
    if isinstance(cause, TimeoutError):
        return PageEvidence(identity, "official_timeout", "Official request timed out.", "warning")
    # A certificate or TLS failure is not temporary, so it is reported as unverified.
    if isinstance(error, OSError) and not isinstance(error, (HTTPError, ssl.SSLError)):
        return PageEvidence(
            identity, "official_network_failure", "Temporary network failure.", "warning"
        )
    return PageEvidence(
        identity,
        "official_response_unverified",
        "Official response was unavailable, malformed or ambiguous.",
        "review",
    )


class _CareerHTML(HTMLParser):
    def __init__(self, page: str):
        super().__init__()
        self.links: list[str] = []
        self.canonicals: list[str | None] = []
        self.scripts: list[str] = []
        self._script_parts: list[str] | None = None
        self.feed(page)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            types = [(value or "").strip().lower() for key, value in attrs if key == "type"]
            if types == ["application/ld+json"]:
                self._script_parts = []
            return
        if tag == "base" and any(key == "href" for key, _ in attrs):
            raise ValueError("career page uses an unsupported base URL")
        if tag not in {"a", "link"}:
            return
        hrefs = [value for key, value in attrs if key == "href"]
        href = hrefs[0] if len(hrefs) == 1 else None
        if tag == "a" and href:
            self.links.append(href)
        if tag == "link" and any(
            key == "rel" and "canonical" in (value or "").lower().split() for key, value in attrs
        ):
            self.canonicals.append(href)

    def handle_data(self, data):
        if self._script_parts is not None:
            self._script_parts.append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self._script_parts is not None:
            self.scripts.append("".join(self._script_parts))
            self._script_parts = None


class _VerifiedCareerOpportunity(RawOpportunity):
    # Private state is issued by the adapter after fetching and checking the page.
    # Pydantic input dictionaries and model_dump() cannot supply this evidence.
    _verified_fields: dict[str, object] | None = PrivateAttr(default=None)


def is_career_page_record(record: object) -> bool:
    """Recognize page records even if their verification evidence was altered."""
    return isinstance(record, _VerifiedCareerOpportunity)


def has_verified_career_page(record: object) -> bool:
    """Check that the raw fields still match what the adapter verified."""
    return (
        isinstance(record, _VerifiedCareerOpportunity)
        and record._verified_fields == record.model_dump()
    )


def _optional_text(value: object) -> str | None:
    return clean_text(value) if isinstance(value, str) else None


def _location(value: object) -> str | None:
    places = value if isinstance(value, list) else [value]
    locations = []
    for place in places:
        address = place.get("address") if isinstance(place, dict) else None
        if isinstance(address, str):
            location = _optional_text(address)
        elif isinstance(address, dict):
            country = address.get("addressCountry")
            if isinstance(country, dict):
                country = country.get("name")
            if isinstance(country, str):
                # schema.org allows "DE" here; C3 would read ", DE" as a US state.
                country = country_name(country)
            parts = (address.get("addressLocality"), address.get("addressRegion"), country)
            location = ", ".join(dict.fromkeys(filter(None, map(_optional_text, parts))))
        else:
            location = None
        if not location:
            return None  # A partial set could hide a conflicting location from C3 scope.
        locations.append(location)
    combined = "; ".join(dict.fromkeys(locations))
    return combined if 0 < len(combined) <= 255 else None


def _publication_date(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value.strip()):
        return published(value.strip() + "T00:00:00+00:00")
    return published(value)


class CareerPageAdapter(SourceAdapter):
    """Read one approved listing and a bounded set of individual posting pages."""

    def __init__(
        self,
        identifier: str,
        employer_name: str,
        fetcher: CareerPageFetcher,
        *,
        max_postings: int = 20,
        personio_account_id: str | None = None,
    ):
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,39}", identifier):
            raise ValueError("invalid career source identifier")
        employer = _optional_text(employer_name)
        if not employer or len(employer) > 255 or not 1 <= max_postings <= 100:
            raise ValueError("invalid career employer or page limit")
        # Saved pages, or live pages only when the supervised pilot asked for them.
        if type(fetcher) is not CareerPageFetcher or not (fetcher.is_offline or fetcher.live_pilot):
            raise TypeError("career pages need a fixture fetcher or the supervised live pilot")
        self.live = fetcher.live_pilot
        # Set only for a reviewed Personio entry: see _verified_posting_id.
        self.personio_account_id = personio_account_id
        self.source_name = CAREER_SOURCE_PREFIX + identifier
        self.employer = employer
        self.fetcher = fetcher
        self.endpoint = fetcher.policy.listing_url
        self.max_postings = max_postings
        self.page_evidence: list[PageEvidence] = []
        # Every verified posting this adapter issued, for the pilot's detailed report.
        self.verified_records: list[RawOpportunity] = []

    def fetch(self) -> Iterator[RawOpportunity]:
        self.page_evidence[:] = [
            PageEvidence(
                None,
                "career_listing_partial",
                "Career listing observations do not count as a complete source inventory.",
            )
        ]
        try:
            listing = self.fetcher.fetch_listing()
            urls = self._discover(listing)
        except (ValueError, RecursionError, OSError) as error:
            self.page_evidence.append(_page_failure(None, error))
            raise
        incomplete = len(urls) > self.max_postings
        for url in urls[: self.max_postings]:
            try:
                record = self.read_posting(url)
            except (ValueError, RecursionError, OSError):
                incomplete = True
                continue
            if record is not None:
                yield record
        if incomplete:
            raise IngestionError(
                "career_snapshot_incomplete",
                "Career listing was truncated or a posting could not be verified.",
            )

    def parse_record(self, raw: dict) -> RawOpportunity:
        raise ValueError("career postings must come from a verified page fetch")

    def read_posting(
        self,
        url: str,
        *,
        official_source: str | None = None,
        evidence: list[PageEvidence] | None = None,
    ) -> RawOpportunity | None:
        """Read an approved posting and issue raw fields with page evidence."""
        if evidence is None:
            evidence = self.page_evidence
        try:
            page = self.fetcher.fetch_posting(url)
            record = self._verified_record(
                page, source=official_source or self.source_name, evidence=evidence
            )
        except (ValueError, RecursionError, OSError) as error:
            evidence.append(_page_failure(url, error))
            raise
        if record is not None:
            self.verified_records.append(record)
        return record

    def _discover(self, listing: VerifiedPage) -> list[str]:
        urls = {}
        for link in _CareerHTML(listing.text).links:
            try:
                url = self.fetcher.policy.posting_url(link, base=listing.url)
            except ValueError:
                continue  # Career listings also contain unrelated navigation links.
            urls[url] = None
            if len(urls) > self.max_postings:
                break
        return list(urls)

    def _verified_record(
        self, page: VerifiedPage, *, source: str, evidence: list[PageEvidence]
    ) -> RawOpportunity | None:
        html = _CareerHTML(page.text)
        postings = list(job_postings(html.scripts, strict=True))
        if len(postings) != 1:
            raise ValueError("expected one structured posting on the detail page")
        posting = postings[0]
        organization = posting.get("hiringOrganization")
        name = _optional_text(organization.get("name")) if isinstance(organization, dict) else None
        if not name or name.casefold() != self.employer.casefold():
            raise ValueError("posting does not attest the approved employer")
        posting_id, official_identifier = self._verified_posting_id(page, posting, html.canonicals)
        status = posting.get("applicationStatus")
        if status == "closed":
            # This opt-in JSON-LD extension is evidence only after identity verification.
            evidence.append(
                PageEvidence(
                    posting_id,
                    "official_posting_closed",
                    "Verified posting explicitly marks applications closed.",
                    "review",
                    ClosedPosting(
                        source,
                        posting_id,
                        page.url,
                        _optional_text(posting.get("title")),
                        self.employer,
                        page.fetched_at,
                    ),
                )
            )
            return None
        description = posting.get("description")
        record = _VerifiedCareerOpportunity(
            source=source,
            source_id=posting_id,
            source_url=page.url,
            title=_optional_text(posting.get("title")),
            organization=self.employer,
            description=description if isinstance(description, str) else None,
            location=_location(posting.get("jobLocation")),
            posted_at=_publication_date(posting.get("datePosted")),
            deadline_raw=_optional_text(posting.get("validThrough")),
            fetched_at=page.fetched_at,
            # The employer's own identifier, kept as provenance next to the URL slug.
            official_identifier=official_identifier,
        )
        record._verified_fields = record.model_dump()
        deadline = parse_deadline(record.deadline_raw)
        if deadline is not None and deadline < page.fetched_at:
            code, message = "official_deadline_expired", "Verified posting deadline has passed."
        elif status == "open":
            code, message = (
                "official_posting_active",
                "Verified posting explicitly accepts applications.",
            )
        else:
            code, message = (
                "official_posting_present",
                "Verified posting is present. Open status is unknown.",
            )
        evidence.append(PageEvidence(posting_id, code, message))
        return record

    def _verified_posting_id(
        self, page: VerifiedPage, posting: dict, canonicals: list[str | None]
    ) -> tuple[str, str | None]:
        """Return the posting ID from the approved route, and the page's own identifier.

        Every URL and identifier the page declares must point to the page we fetched.
        """
        policy = self.fetcher.policy
        posting_id = policy.posting_id(page.url)
        urls = list(canonicals)
        if "url" in posting:
            urls.append(posting["url"])
        for url in urls:
            link = _without_language(url)
            if not isinstance(link, str) or policy.posting_url(link, base=page.url) != page.url:
                raise ValueError("posting URL conflicts with the fetched page")
        identifier = posting.get("identifier")
        if isinstance(identifier, dict):
            identifier = identifier.get("value")
        if type(identifier) is int:
            identifier = str(identifier)
        accepted = {posting_id}
        if self.personio_account_id is not None:
            # Personio writes "<position id>-<account id>". The account ID is the one
            # recorded in the reviewed registry entry, never inferred from the page.
            if not posting_id.isdigit():
                raise ValueError("Personio posting IDs are numeric")
            accepted.add(f"{posting_id}-{self.personio_account_id}")
        # The pilot requires each declared identity to corroborate the one approved route.
        if ("identifier" in posting and identifier not in accepted) or (
            not urls and identifier is None
        ):
            raise ValueError("posting identity is missing or contradictory")
        return posting_id, identifier
