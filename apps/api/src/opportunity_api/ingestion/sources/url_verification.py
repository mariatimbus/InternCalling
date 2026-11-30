"""Verify career-page URLs and read approved pages through a checked transport.

The pilot uses ``FixtureTransport``. ``live_transport.PinnedHTTPSTransport`` meets
the same contract over the network, but no registry or discovery entry point
accepts it until the team approves live fetching.
"""

import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from ipaddress import IPv6Address, ip_address
from typing import TYPE_CHECKING
from urllib.parse import urljoin, urlsplit
from urllib.robotparser import RobotFileParser

from .http import USER_AGENT

if TYPE_CHECKING:
    from .live_transport import PinnedHTTPSTransport

_HOST_LABEL = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
_HOSTNAME = re.compile(rf"(?:{_HOST_LABEL}\.)+[a-z](?:[a-z0-9-]{{0,61}}[a-z0-9])?")
_PATH_SEGMENT = re.compile(r"[A-Za-z0-9._~-]+")
_MAX_URL_LENGTH = 512
_MAX_RESPONSE_BYTES = 1_000_000
_MAX_TIMEOUT = 5.0
_MAX_CRAWL_DELAY = 10.0
_PAGE_PROOF = object()


class URLVerificationError(ValueError):
    """An unapproved or unsafe URL or connection destination."""


class PageFetchError(ValueError):
    """An approved page could not be read under the fixture fetch policy."""

    def __init__(self, message: str, *, http_status: int | None = None):
        super().__init__(message)
        self.http_status = http_status


def is_dns_hostname(value: str) -> bool:
    """Recognize the DNS hostname form supported by the career-page pilot."""
    return len(value) <= 253 and _HOSTNAME.fullmatch(value) is not None


def _safe_path(path: str) -> bool:
    segments = path.removeprefix("/").removesuffix("/").split("/")
    return path == "/" or all(
        _PATH_SEGMENT.fullmatch(segment) and segment not in {".", ".."} for segment in segments
    )


def _split_url(value: str):
    # Check before urlsplit or urljoin can discard whitespace or normalize a path.
    if (
        not isinstance(value, str)
        or not 0 < len(value) <= _MAX_URL_LENGTH
        or any(not 33 <= ord(char) <= 126 or char in "\\%?#" for char in value)
    ):
        raise URLVerificationError("Career URL uses unsupported characters.")
    try:
        parts = urlsplit(value)
    except ValueError:
        raise URLVerificationError("Career URL cannot be parsed.") from None
    if not _safe_path(parts.path):
        raise URLVerificationError("Career URL has an unsupported path.")
    return parts


@dataclass(frozen=True)
class CareerURLPolicy:
    """Approve one hostname, one listing and a tenant-specific posting path."""

    hostname: str
    listing_path: str
    posting_prefix: str

    def __post_init__(self):
        if not is_dns_hostname(self.hostname):
            raise URLVerificationError("Expected an exact lowercase DNS hostname.")
        if not self.listing_path.startswith("/") or not _safe_path(self.listing_path):
            raise URLVerificationError("Invalid approved careers listing path.")
        if (
            not self.posting_prefix.startswith("/")
            or not self.posting_prefix.endswith("/")
            or self.posting_prefix == "/"
            or not _safe_path(self.posting_prefix)
        ):
            raise URLVerificationError("Expected an explicit posting path prefix.")
        self._absolute_url(self.listing_url)

    @property
    def listing_url(self) -> str:
        return f"https://{self.hostname}{self.listing_path}"

    def _absolute_url(self, value: str) -> str:
        parts = _split_url(value)
        if parts.scheme != "https" or parts.netloc.lower() not in {
            self.hostname,
            f"{self.hostname}:443",
        }:
            raise URLVerificationError("Career URL must use the approved HTTPS authority.")
        return f"https://{self.hostname}{parts.path}"

    def _posting_slug(self, url: str) -> str:
        path = urlsplit(url).path
        slug = path.removeprefix(self.posting_prefix)
        if url == self.listing_url or slug == path or not _PATH_SEGMENT.fullmatch(slug):
            raise URLVerificationError("Career URL does not identify an approved posting.")
        return slug

    def posting_url(self, value: str, *, base: str | None = None) -> str:
        """Resolve a relative link on an approved page and verify its posting identity."""
        parts = _split_url(value)
        if not parts.scheme:
            if base is None or value.startswith("//"):
                raise URLVerificationError("Career link needs an approved base URL.")
            base = self._absolute_url(base)
            if base != self.listing_url:
                self._posting_slug(base)
            value = urljoin(base, value)
        url = self._absolute_url(value)
        self._posting_slug(url)
        return url

    def posting_id(self, url: str) -> str:
        """Use the stable slug inside the approved employer's posting path."""
        return self._posting_slug(self._absolute_url(url))


def require_public_destination(address: str) -> str:
    """Reject non-public and special-purpose addresses before transport."""
    if not isinstance(address, str):
        raise URLVerificationError("Career destination must be an IP address.")
    try:
        destination = ip_address(address)
    except ValueError:
        raise URLVerificationError("Career destination must be an IP address.") from None
    if (
        not destination.is_global
        or destination.is_multicast
        or destination.is_reserved
        or (
            isinstance(destination, IPv6Address)
            and (destination.is_site_local or destination.scope_id or destination.ipv4_mapped)
        )
    ):
        raise URLVerificationError("Career destination is not a public unicast address.")
    return address


@dataclass(frozen=True)
class PageResponse:
    """Status and body of one page request, from fixtures or the live transport."""

    body: bytes
    status: int = 200
    # Simulated duration for fixtures; the live transport measures real time instead.
    elapsed: float = 0.0


# Fixtures and existing tests build responses under this name.
FixtureResponse = PageResponse


class FixtureTransport:
    """Serve in-memory responses bound to the supplied simulated connection address."""

    def __init__(self, destinations: Mapping[str, str], responses: Mapping[str, FixtureResponse]):
        self._destinations = dict(destinations)
        self._responses = {
            (url, self._destinations.get(urlsplit(url).hostname)): response
            for url, response in responses.items()
        }

    def resolve(self, hostname: str) -> str:
        try:
            return self._destinations[hostname]
        except KeyError:
            raise URLVerificationError("Career destination unavailable in fixtures.") from None

    def request(
        self, url: str, destination: str, *, timeout: float, max_bytes: int
    ) -> PageResponse:
        # Binding the response to the checked address models a pinned connection.
        # A live implementation must enforce that binding at the socket and verify TLS.
        try:
            response = self._responses[url, destination]
        except KeyError:
            raise PageFetchError("Career response unavailable for the verified address.") from None
        if not 0 <= response.elapsed <= timeout:
            raise TimeoutError("Career request exceeded its deadline.")
        if len(response.body) > max_bytes:
            raise PageFetchError("Career response exceeded its size limit.")
        return response


@dataclass(frozen=True, init=False)
class VerifiedPage:
    """A successfully read fixture page with its verified URL and retrieval time."""

    url: str
    text: str
    fetched_at: datetime

    def __init__(self, url: str, text: str, *, _proof: object):
        if _proof is not _PAGE_PROOF:
            raise TypeError("Verified pages must be issued by the fetcher.")
        object.__setattr__(self, "url", url)
        object.__setattr__(self, "text", text)
        object.__setattr__(self, "fetched_at", datetime.now(UTC))


class CareerPageFetcher:
    """Read approved pages with robots checks and no redirects."""

    def __init__(
        self,
        policy: CareerURLPolicy,
        transport: "FixtureTransport | PinnedHTTPSTransport",
        *,
        timeout: float = _MAX_TIMEOUT,
        max_bytes: int = _MAX_RESPONSE_BYTES,
        live_pilot: bool = False,
    ):
        # Imported here because the live transport builds on this module.
        from .live_transport import PinnedHTTPSTransport

        if type(transport) not in (FixtureTransport, PinnedHTTPSTransport):
            raise TypeError("Career pages need the fixture or the pinned HTTPS transport.")
        live = type(transport) is PinnedHTTPSTransport
        if live and not live_pilot:
            # Network access is never a default: only the supervised pilot asks for it.
            raise TypeError("Live career pages are allowed only in the supervised pilot.")
        self.live_pilot = live
        if not (0 < timeout <= _MAX_TIMEOUT and 0 < max_bytes <= _MAX_RESPONSE_BYTES):
            raise ValueError("Career request limits exceed the pilot bounds.")
        self.policy = policy
        self._transport = transport
        self._timeout = timeout
        self._max_bytes = max_bytes
        self._robots: RobotFileParser | None = None

    @property
    def is_offline(self) -> bool:
        """True while pages come from in-memory fixtures, as the pilot requires."""
        return type(self._transport) is FixtureTransport

    def fetch_listing(self) -> VerifiedPage:
        return self._fetch_page(self.policy.listing_url)

    def fetch_posting(self, url: str) -> VerifiedPage:
        return self._fetch_page(self.policy.posting_url(url))

    def _request(self, url: str) -> PageResponse:
        # Use the same checked address for the request, with no second lookup by transport.
        destination = require_public_destination(self._transport.resolve(self.policy.hostname))
        return self._transport.request(
            url, destination, timeout=self._timeout, max_bytes=self._max_bytes
        )

    @staticmethod
    def _decode(response: PageResponse) -> str:
        try:
            return response.body.decode("utf-8-sig")
        except UnicodeDecodeError:
            raise PageFetchError("Career response is not UTF-8.") from None

    def _load_robots(self) -> RobotFileParser:
        robots_url = f"https://{self.policy.hostname}/robots.txt"
        response = self._request(robots_url)
        if response.status not in {200, 404}:
            raise PageFetchError(
                "Career robots policy is unavailable.", http_status=response.status
            )
        # A missing robots file has no supplied rules. Other failures block the fetch.
        rules = RobotFileParser()
        rules.parse(self._decode(response).splitlines() if response.status == 200 else [])
        delay = rules.crawl_delay(USER_AGENT)
        if delay is not None:
            if float(delay) > _MAX_CRAWL_DELAY:
                raise PageFetchError("Career robots crawl delay is longer than the pilot allows.")
            slow_down = getattr(self._transport, "slow_down", None)
            if slow_down is not None:
                slow_down(float(delay))
        return rules

    def _fetch_page(self, url: str) -> VerifiedPage:
        if self._robots is None:
            self._robots = self._load_robots()
        if not self._robots.can_fetch(USER_AGENT, url):
            raise PageFetchError("Career robots policy disallows this page.")
        response = self._request(url)
        if response.status != 200:
            raise PageFetchError(
                "Career page returned an unsupported status.", http_status=response.status
            )
        return VerifiedPage(url, self._decode(response), _proof=_PAGE_PROOF)
