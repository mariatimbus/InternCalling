"""HTTPS transport for approved career pages, pinned to a checked public IP address.

It uses only the standard library and follows the ``FixtureTransport`` contract:
``CareerPageFetcher`` calls ``resolve()``, checks the address, then calls
``request()`` with that exact address. The transport never looks the hostname up a
second time, so a DNS answer that changes in between (DNS rebinding) cannot
redirect the connection.

Guarantees:

* TCP goes to the checked IP literal on port 443. No DNS, no proxies:
  ``http.client`` ignores ``HTTPS_PROXY`` and friends.
* TLS verifies the certificate against the original hostname, which is also sent
  as SNI and as the HTTP ``Host`` header.
* Redirects are returned as plain responses. The fetcher rejects anything but 200.
* DNS, connect, every read and the whole request have time limits. The body is
  capped. Requests are spaced out and retried at most once, only after temporary
  failures.

Only the supervised pilot (``python -m opportunity_api.ingestion.pilot --live``)
may use it: fetchers, the registry and the runner refuse it everywhere else.
"""

import http.client
import socket
import ssl
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from ipaddress import ip_address
from urllib.parse import urlsplit

from .http import USER_AGENT
from .url_verification import (
    PageFetchError,
    PageResponse,
    URLVerificationError,
    is_dns_hostname,
    require_public_destination,
)

HTTPS_PORT = 443
MAX_DNS_TIMEOUT = 5.0
MAX_REQUESTS = 500
MAX_TIME_BUDGET = 3600.0
# Temporary server failures worth one more try. 429 is respected, never retried.
RETRY_STATUSES = frozenset({502, 503, 504})

_lookup_pool: ThreadPoolExecutor | None = None


class BudgetExhausted(PageFetchError):
    """The pilot used up its request or time budget. Later pages are not fetched."""


def system_lookup(hostname: str, timeout: float) -> list[str]:
    """Resolve ``hostname`` with the system resolver, waiting at most ``timeout`` seconds.

    ``getaddrinfo`` cannot be cancelled. A stuck lookup keeps its worker until the
    resolver gives up, so the pool stays small and later lookups time out instead
    of piling up threads.
    """
    global _lookup_pool
    if _lookup_pool is None:
        _lookup_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="career-dns")
    lookup = _lookup_pool.submit(socket.getaddrinfo, hostname, HTTPS_PORT, type=socket.SOCK_STREAM)
    try:
        answers = lookup.result(timeout=timeout)
    except TimeoutError:
        lookup.cancel()
        raise TimeoutError("DNS lookup exceeded its deadline.") from None
    return list(dict.fromkeys(answer[4][0] for answer in answers))


def open_tcp(address: str, port: int, timeout: float) -> socket.socket:
    """Connect to an IP literal. No hostname is involved, so no DNS happens."""
    family = socket.AF_INET6 if ip_address(address).version == 6 else socket.AF_INET
    connection = socket.socket(family, socket.SOCK_STREAM)
    try:
        connection.settimeout(timeout)
        connection.connect((address, port))
    except BaseException:
        connection.close()
        raise
    return connection


def _request_target(url: str) -> tuple[str, str]:
    """Return (hostname, path) for a credential-free HTTPS URL on the default port."""
    parts = urlsplit(url)
    hostname = parts.hostname
    if (
        parts.scheme != "https"
        or parts.username is not None
        or parts.password is not None
        or parts.port not in (None, HTTPS_PORT)
        or not hostname
        or not is_dns_hostname(hostname)
        or parts.query
        or parts.fragment
    ):
        raise URLVerificationError("Live requests need a plain HTTPS URL on port 443.")
    return hostname, parts.path or "/"


class _PinnedConnection(http.client.HTTPSConnection):
    """An HTTPS connection to ``hostname`` whose TCP socket goes to one checked address."""

    def __init__(self, hostname, address, *, tls, timeout, open_socket):
        super().__init__(hostname, HTTPS_PORT, timeout=timeout, context=tls)
        self.address = address
        self.tls = tls
        self.open_socket = open_socket
        self.raw_sock = None

    def connect(self):
        self.raw_sock = self.open_socket(self.address, HTTPS_PORT, self.timeout)
        try:
            # Confirm the peer before sending anything, including the TLS hello.
            peer = self.raw_sock.getpeername()[0]
            if ip_address(peer) != ip_address(self.address):
                raise URLVerificationError("Connected peer differs from the checked address.")
            # server_hostname sends SNI and checks the certificate for the real host.
            self.sock = self.tls.wrap_socket(self.raw_sock, server_hostname=self.host)
        except BaseException:
            self.raw_sock.close()
            raise


def _shut_down(connection: _PinnedConnection) -> None:
    """Shut the TCP connection down so that any blocked read returns at once."""
    sock = connection.sock or connection.raw_sock
    if sock is None:
        return
    # An extra handle on the same descriptor reaches TCP under the TLS layer.
    with suppress(OSError, ValueError):
        handle = socket.socket(fileno=sock.fileno())
        try:
            handle.shutdown(socket.SHUT_RDWR)
        finally:
            handle.detach()  # the connection still owns and closes the descriptor


class _Deadline:
    """Cut a connection off when its total request time runs out."""

    def __init__(self, connection: _PinnedConnection, seconds: float):
        self.expired = False
        self._timer = threading.Timer(seconds, self._expire, args=(connection,))
        self._timer.daemon = True

    def _expire(self, connection: _PinnedConnection) -> None:
        self.expired = True
        _shut_down(connection)

    def __enter__(self) -> "_Deadline":
        self._timer.start()
        return self

    def __exit__(self, *_exc) -> None:
        self._timer.cancel()


def _read_body(response: http.client.HTTPResponse, max_bytes: int) -> bytes:
    declared = response.getheader("Content-Length")
    if declared and declared.isdigit() and int(declared) > max_bytes:
        raise PageFetchError("Career response exceeded its size limit.")
    body = response.read(max_bytes + 1)  # one extra byte reveals an oversized body
    if len(body) > max_bytes:
        raise PageFetchError("Career response exceeded its size limit.")
    return body


class PinnedHTTPSTransport:
    """Fetch approved pages over HTTPS from checked public addresses, with strict limits."""

    def __init__(
        self,
        *,
        dns_timeout: float = 2.0,
        request_interval: float = 1.0,
        max_attempts: int = 2,
        max_requests: int = 50,
        time_budget: float = 600.0,
        tls: ssl.SSLContext | None = None,
        lookup: Callable[[str, float], list[str]] = system_lookup,
        open_socket: Callable[[str, int, float], socket.socket] = open_tcp,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ):
        if not 0 < dns_timeout <= MAX_DNS_TIMEOUT:
            raise ValueError("DNS timeout must be between 0 and 5 seconds.")
        if request_interval < 1 or not 1 <= max_attempts <= 2:
            raise ValueError("Use at least one second between requests and at most one retry.")
        if not (1 <= max_requests <= MAX_REQUESTS and 0 < time_budget <= MAX_TIME_BUDGET):
            raise ValueError("The pilot needs a bounded request count and duration.")
        tls = ssl.create_default_context() if tls is None else tls
        if tls.verify_mode != ssl.CERT_REQUIRED or not tls.check_hostname:
            raise ValueError("TLS must verify both the certificate and the hostname.")
        self.tls = tls
        self._dns_timeout = dns_timeout
        self._interval = request_interval
        self._max_attempts = max_attempts
        self._lookup = lookup
        self._open_socket = open_socket
        self._clock = clock
        self._sleep = sleep
        self._last_request_at: float | None = None
        self._max_requests = max_requests
        self._time_budget = time_budget
        self._started_at: float | None = None
        self.requests_sent = 0

    def slow_down(self, seconds: float) -> None:
        """Honor a site's robots.txt Crawl-delay (the fetcher caps how long it may be)."""
        self._interval = max(self._interval, seconds)

    def _spend_budget(self) -> None:
        now = self._clock()
        if self._started_at is None:
            self._started_at = now
        if self.requests_sent >= self._max_requests:
            raise BudgetExhausted("Live pilot request budget is used up.")
        if now - self._started_at > self._time_budget:
            raise BudgetExhausted("Live pilot time budget is used up.")
        self.requests_sent += 1

    def resolve(self, hostname: str) -> str:
        """Look the hostname up once and return an address only if every answer is public."""
        if not is_dns_hostname(hostname):
            raise URLVerificationError("Expected an exact DNS hostname.")
        addresses = self._lookup(hostname, self._dns_timeout)
        if not addresses:
            raise URLVerificationError("Career hostname has no addresses.")
        # A single private answer is enough to refuse: it may be a rebinding attempt.
        checked = [require_public_destination(address) for address in addresses]
        return checked[0]

    def request(
        self, url: str, destination: str, *, timeout: float, max_bytes: int
    ) -> PageResponse:
        """GET ``url`` from ``destination``, retrying once after a temporary failure."""
        hostname, path = _request_target(url)
        require_public_destination(destination)
        attempt = 1
        while True:
            self._spend_budget()  # every attempt counts, including retries
            self._wait_for_turn()
            last_attempt = attempt >= self._max_attempts
            try:
                response = self._request_once(hostname, path, destination, timeout, max_bytes)
            except (TimeoutError, ConnectionError):
                # TLS and certificate errors are neither of these, so they are never retried.
                if last_attempt:
                    raise
            else:
                if last_attempt or response.status not in RETRY_STATUSES:
                    return response
            attempt += 1

    def _wait_for_turn(self) -> None:
        """Keep at least ``request_interval`` seconds between two requests."""
        if self._last_request_at is not None:
            wait = self._last_request_at + self._interval - self._clock()
            if wait > 0:
                self._sleep(wait)
        self._last_request_at = self._clock()

    def _request_once(
        self, hostname: str, path: str, destination: str, timeout: float, max_bytes: int
    ) -> PageResponse:
        connection = _PinnedConnection(
            hostname, destination, tls=self.tls, timeout=timeout, open_socket=self._open_socket
        )
        deadline = _Deadline(connection, timeout)
        try:
            with deadline:
                connection.request("GET", path, headers={"User-Agent": USER_AGENT})
                response = connection.getresponse()
                body = _read_body(response, max_bytes)
            if deadline.expired:  # the cut-off can look like an early end of the body
                raise TimeoutError("Career request exceeded its total deadline.")
            return PageResponse(body, response.status)
        except Exception as error:
            if deadline.expired:
                raise TimeoutError("Career request exceeded its total deadline.") from None
            if isinstance(error, http.client.HTTPException) and not isinstance(
                error, ConnectionError
            ):
                raise PageFetchError("Career response is not valid HTTP.") from None
            raise
        finally:
            connection.close()
