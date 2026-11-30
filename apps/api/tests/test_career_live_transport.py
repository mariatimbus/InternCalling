"""The pinned HTTPS transport, exercised with simulated DNS, sockets and TLS only."""

import io
import json
import socket
import ssl
import threading
import time
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from opportunity_api.core.database import Base
from opportunity_api.ingestion.discovery import run_discovery
from opportunity_api.ingestion.persistence import OpportunityStore
from opportunity_api.ingestion.registry import build_registry
from opportunity_api.ingestion.runner import IngestionRunner
from opportunity_api.ingestion.sources.careers import _page_failure
from opportunity_api.ingestion.sources.live_transport import (
    BudgetExhausted,
    PinnedHTTPSTransport,
    open_tcp,
    system_lookup,
)
from opportunity_api.ingestion.sources.url_verification import (
    CareerPageFetcher,
    CareerURLPolicy,
    PageFetchError,
    PageResponse,
    URLVerificationError,
)

HOST = "careers.example"
PUBLIC_IP = "93.184.216.34"
POSTING = f"https://{HOST}/acme/openings/intern-124"


@pytest.fixture(autouse=True)
def block_network(monkeypatch):
    def forbidden(*_args, **_kwargs):
        pytest.fail("transport tests must run without network access")

    monkeypatch.setattr("socket.getaddrinfo", forbidden)
    monkeypatch.setattr("socket.create_connection", forbidden)


def http_response(status=200, body=b"page", *, headers=(), length=True):
    lines = [f"HTTP/1.1 {status} Status", *headers]
    if length:
        lines.append(f"Content-Length: {len(body)}")
    return ("\r\n".join(lines) + "\r\n\r\n").encode() + body


class FakeSocket:
    """Replays one HTTP response and records what the client sends."""

    def __init__(self, peer, response):
        self.peer = peer
        self.response = response
        self.sent = b""
        self.closed = False

    def getpeername(self):
        return (self.peer, 443)

    def sendall(self, data):
        self.sent += data

    def makefile(self, _mode):
        return io.BytesIO(self.response)

    def settimeout(self, _seconds):
        pass

    def fileno(self):
        return -1

    def close(self):
        self.closed = True


class FakeTLS:
    """Stands in for a verifying SSLContext and records the SNI hostname."""

    verify_mode = ssl.CERT_REQUIRED
    check_hostname = True

    def __init__(self, error=None):
        self.server_names = []
        self.error = error

    def wrap_socket(self, sock, server_hostname):
        self.server_names.append(server_hostname)
        if self.error is not None:
            raise self.error
        return sock


class FakeNetwork:
    """Serves scripted responses, one per connection, and records every dialed address."""

    def __init__(self, *responses, peer=None):
        self.responses = list(responses)
        self.peer = peer
        self.dialed = []
        self.sockets = []

    def open_socket(self, address, port, _timeout):
        self.dialed.append((address, port))
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        sock = FakeSocket(self.peer or address, response)
        self.sockets.append(sock)
        return sock


class FakeClock:
    def __init__(self):
        self.now = 0.0
        self.slept = []

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds


def transport(network, *, answers=(PUBLIC_IP,), lookup=None, tls=None, clock=None, **options):
    clock = clock or FakeClock()
    return PinnedHTTPSTransport(
        lookup=lookup or (lambda _host, _timeout: list(answers)),
        open_socket=network.open_socket,
        tls=tls or FakeTLS(),
        clock=clock,
        sleep=clock.sleep,
        **options,
    )


def fetcher_for(live):
    policy = CareerURLPolicy(HOST, "/acme/openings/", "/acme/openings/")
    return CareerPageFetcher(policy, live, live_pilot=True)


def pilot_config(tmp_path):
    """A reviewed synthetic careers entry and switches, as the live pilot reads them."""
    employers, providers = tmp_path / "employers.json", tmp_path / "providers.json"
    employers.write_text(
        json.dumps(
            [
                {
                    "provider": "careers",
                    "identifier": "acme",
                    "name": "Acme Robotics",
                    "hostname": HOST,
                    "listing_path": "/acme/openings",
                    "posting_prefix": "/acme/openings/",
                    "enabled": True,
                    "verification": {
                        "official_listing_url": f"https://{HOST}/acme/openings",
                        "reviewed_on": "2026-11-30",
                        "reviewed_by": "fixture-reviewer",
                    },
                }
            ]
        )
    )
    providers.write_text(
        json.dumps({"greenhouse": False, "lever": False, "smartrecruiters": False, "careers": True})
    )
    return employers, providers


def test_connects_to_the_checked_address_with_sni_and_ignores_proxies(monkeypatch):
    monkeypatch.setenv("HTTPS_PROXY", "http://proxy.invalid:3128")
    monkeypatch.setenv("ALL_PROXY", "http://proxy.invalid:3128")
    network = FakeNetwork(http_response(body=b"hello"))
    tls = FakeTLS()

    response = transport(network, tls=tls).request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)

    assert response == PageResponse(b"hello", 200)
    assert network.dialed == [(PUBLIC_IP, 443)]  # the IP literal, never the proxy or hostname
    assert tls.server_names == [HOST]  # SNI and certificate check use the real hostname
    sent = network.sockets[0].sent.decode()
    assert sent.startswith("GET /acme/openings/intern-124 HTTP/1.1\r\n")
    assert f"Host: {HOST}\r\n" in sent
    assert network.sockets[0].closed


def test_fetcher_reads_robots_and_page_through_the_pinned_transport():
    lookups = []
    network = FakeNetwork(http_response(200, b"User-agent: *\nAllow: /"), http_response())
    live = transport(network, lookup=lambda host, _timeout: lookups.append(host) or [PUBLIC_IP])

    page = fetcher_for(live).fetch_posting(POSTING)

    assert page.text == "page"
    assert lookups == [HOST, HOST]  # one checked lookup per request, none inside request()
    assert network.dialed == [(PUBLIC_IP, 443), (PUBLIC_IP, 443)]


def test_dns_rebinding_after_robots_never_reaches_the_private_address():
    answers = iter([[PUBLIC_IP], ["127.0.0.1"]])
    network = FakeNetwork(http_response(404, b""), http_response())
    live = transport(network, lookup=lambda _host, _timeout: next(answers))

    with pytest.raises(URLVerificationError):
        fetcher_for(live).fetch_posting(POSTING)
    assert network.dialed == [(PUBLIC_IP, 443)]  # only robots.txt, on the public address


@pytest.mark.parametrize(
    "answers",
    [
        [],
        [PUBLIC_IP, "10.0.0.5"],
        ["127.0.0.1"],
        ["169.254.169.254"],
        ["::1"],
        ["fe80::1%en0"],
        ["0.0.0.0"],
        ["240.0.0.1"],
        ["::ffff:93.184.216.34"],
    ],
)
def test_any_non_public_dns_answer_is_refused_before_connecting(answers):
    network = FakeNetwork()
    with pytest.raises(URLVerificationError):
        fetcher_for(transport(network, answers=answers)).fetch_posting(POSTING)
    assert network.dialed == []


def test_system_lookup_has_a_deadline_and_returns_unique_addresses(monkeypatch):
    release = threading.Event()

    def stalled(*_args, **_kwargs):
        release.wait(5)
        return []

    monkeypatch.setattr(socket, "getaddrinfo", stalled)
    started = time.monotonic()
    with pytest.raises(TimeoutError):
        system_lookup(HOST, 0.05)
    assert time.monotonic() - started < 1
    release.set()

    answer = (socket.AF_INET, socket.SOCK_STREAM, 6, "", (PUBLIC_IP, 443))
    monkeypatch.setattr(socket, "getaddrinfo", lambda *_args, **_kwargs: [answer, answer])
    assert system_lookup(HOST, 1) == [PUBLIC_IP]


def test_a_different_connected_peer_is_refused_before_tls():
    network = FakeNetwork(http_response(), peer="198.51.100.7")
    tls = FakeTLS()
    with pytest.raises(URLVerificationError):
        transport(network, tls=tls).request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)
    assert tls.server_names == []
    assert network.sockets[0].closed


def test_tls_must_verify_certificates_and_hostnames():
    default = PinnedHTTPSTransport()
    assert default.tls.verify_mode == ssl.CERT_REQUIRED and default.tls.check_hostname
    with pytest.raises(ValueError, match="TLS must verify"):
        PinnedHTTPSTransport(tls=ssl._create_unverified_context())
    no_hostname_check = ssl.create_default_context()
    no_hostname_check.check_hostname = False
    with pytest.raises(ValueError, match="TLS must verify"):
        PinnedHTTPSTransport(tls=no_hostname_check)


def test_certificate_failure_is_not_retried_and_is_reported_as_unverified():
    failure = ssl.SSLCertVerificationError("certificate verify failed")
    network = FakeNetwork(http_response(), http_response())
    with pytest.raises(ssl.SSLCertVerificationError) as error:
        transport(network, tls=FakeTLS(failure)).request(
            POSTING, PUBLIC_IP, timeout=5, max_bytes=100
        )
    assert len(network.dialed) == 1
    assert _page_failure(POSTING, error.value).code == "official_response_unverified"


def test_redirect_is_returned_to_the_fetcher_and_never_followed():
    redirect = http_response(301, b"", headers=["Location: https://elsewhere.example/"])
    network = FakeNetwork(http_response(404, b""), redirect)
    with pytest.raises(PageFetchError) as error:
        fetcher_for(transport(network)).fetch_posting(POSTING)
    assert error.value.http_status == 301
    assert network.dialed == [(PUBLIC_IP, 443), (PUBLIC_IP, 443)]


@pytest.mark.parametrize("length", [True, False])
def test_response_body_is_capped(length):
    network = FakeNetwork(http_response(body=b"x" * 101, length=length))
    with pytest.raises(PageFetchError, match="size limit"):
        transport(network).request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)


def test_total_deadline_cuts_off_a_server_that_keeps_dripping_bytes():
    client, server = socket.socketpair()

    class PinnedPeer(socket.socket):
        def getpeername(self):
            return (PUBLIC_IP, 443)

    pinned = PinnedPeer(fileno=client.detach())

    def drip():
        # One byte at a time: no single read is slow, only the whole response.
        try:
            for byte in b"HTTP/1.1 200 OK\r\n" * 100:
                server.sendall(bytes([byte]))
                time.sleep(0.02)
        except OSError:
            pass

    threading.Thread(target=drip, daemon=True).start()
    live = PinnedHTTPSTransport(
        lookup=lambda *_: [PUBLIC_IP],
        open_socket=lambda *_: pinned,
        tls=FakeTLS(),
        max_attempts=1,
    )
    started = time.monotonic()
    with pytest.raises(TimeoutError, match="total deadline"):
        live.request(POSTING, PUBLIC_IP, timeout=0.3, max_bytes=100)
    assert time.monotonic() - started < 2
    server.close()


def test_requests_are_spaced_by_the_minimum_interval():
    clock = FakeClock()
    network = FakeNetwork(http_response(), http_response())
    live = transport(network, clock=clock, request_interval=1.5)
    live.request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)
    live.request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)
    assert clock.slept == [1.5]


@pytest.mark.parametrize(
    ("script", "expected_status", "attempts"),
    [
        ([TimeoutError(), http_response()], 200, 2),
        ([ConnectionResetError(), http_response()], 200, 2),
        ([http_response(503, b""), http_response()], 200, 2),
        ([http_response(503, b""), http_response(503, b"")], 503, 2),
        ([http_response(429, b""), http_response()], 429, 1),
        ([http_response(404, b""), http_response()], 404, 1),
    ],
)
def test_only_temporary_failures_are_retried_once(script, expected_status, attempts):
    network = FakeNetwork(*script)
    response = transport(network).request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)
    assert response.status == expected_status
    assert len(network.dialed) == attempts


def test_repeated_timeouts_stop_after_the_retry_budget():
    network = FakeNetwork(TimeoutError(), TimeoutError(), http_response())
    with pytest.raises(TimeoutError):
        transport(network).request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)
    assert len(network.dialed) == 2


@pytest.mark.parametrize(
    ("url", "destination"),
    [
        (f"http://{HOST}/acme/openings/intern-124", PUBLIC_IP),
        (f"https://user@{HOST}/acme/openings/intern-124", PUBLIC_IP),
        (f"https://{HOST}:8443/acme/openings/intern-124", PUBLIC_IP),
        (f"{POSTING}?tracking=1", PUBLIC_IP),
        (f"https://{PUBLIC_IP}/acme/openings/intern-124", PUBLIC_IP),
        (POSTING, "10.0.0.1"),
        (POSTING, "localhost"),
    ],
)
def test_unsafe_urls_and_destinations_are_refused_before_connecting(url, destination):
    network = FakeNetwork(http_response())
    with pytest.raises(URLVerificationError):
        transport(network).request(url, destination, timeout=5, max_bytes=100)
    assert network.dialed == []


def test_live_pages_need_the_explicit_pilot_switch_at_every_entry_point(tmp_path):
    live = transport(FakeNetwork())
    policy = CareerURLPolicy(HOST, "/acme/openings/", "/acme/openings/")
    with pytest.raises(TypeError, match="supervised pilot"):
        CareerPageFetcher(policy, live)
    with Session(create_engine("sqlite://")) as session, pytest.raises(TypeError):
        run_discovery(session, [], ats_transport=live)  # ATS pages stay fixture-only

    employers, providers = pilot_config(tmp_path)
    selection = dict(career_selection=["careers.acme"], career_transport=live)
    with pytest.raises(ValueError, match="supervised live pilot"):
        build_registry(providers=providers, employers=employers, **selection)
    (adapter,) = build_registry(
        providers=providers, employers=employers, live_pilot=True, **selection
    ).resolve()
    assert adapter.live


def test_live_pilot_pages_are_always_a_dry_run(tmp_path):
    network = FakeNetwork()
    live = transport(network)
    employers, providers = pilot_config(tmp_path)
    (adapter,) = build_registry(
        providers=providers,
        employers=employers,
        career_selection=["careers.acme"],
        career_transport=live,
        live_pilot=True,
    ).resolve()
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        runner = IngestionRunner(OpportunityStore(session), allow_page_writes=True)
        report = runner.run([adapter])
    assert any(issue.code == "career_dry_run_required" for issue in report.issues)
    assert network.dialed == []  # refused before any request


def test_scheduled_ingestion_has_no_way_to_reach_the_live_pilot():
    root = Path(__file__).resolve().parents[3]
    workflows = "\n".join(path.read_text() for path in (root / ".github").rglob("*.yml"))
    assert "ingestion.pilot" not in workflows and "live_pilot" not in workflows
    for module in ("cli.py", "registry.py"):
        source = (root / "apps/api/src/opportunity_api/ingestion" / module).read_text()
        assert "ingestion.pilot" not in source
    cli_source = (root / "apps/api/src/opportunity_api/ingestion/cli.py").read_text()
    assert "live_pilot" not in cli_source and "PinnedHTTPSTransport" not in cli_source


def test_request_budget_stops_the_pilot():
    network = FakeNetwork(http_response(), http_response(), http_response())
    live = transport(network, max_requests=2)
    live.request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)
    live.request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)
    with pytest.raises(BudgetExhausted):
        live.request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)
    assert len(network.dialed) == 2
    assert _page_failure(POSTING, BudgetExhausted("x")).code == "live_budget_exhausted"


def test_time_budget_stops_the_pilot():
    clock = FakeClock()
    live = transport(FakeNetwork(http_response(), http_response()), clock=clock, time_budget=60)
    live.request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)
    clock.now += 120
    with pytest.raises(BudgetExhausted):
        live.request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)


@pytest.mark.parametrize(("delay", "allowed"), [("3", True), ("30", False)])
def test_robots_crawl_delay_is_honored_or_refused(delay, allowed):
    robots = f"User-agent: *\nCrawl-delay: {delay}\nAllow: /".encode()
    clock = FakeClock()
    network = FakeNetwork(http_response(200, robots), http_response(), http_response())
    fetcher = fetcher_for(transport(network, clock=clock))
    if not allowed:
        with pytest.raises(PageFetchError, match="crawl delay"):
            fetcher.fetch_posting(POSTING)
        return
    fetcher.fetch_posting(POSTING)
    fetcher.fetch_posting(POSTING)
    assert clock.slept[-1] == pytest.approx(3.0)


def test_malformed_http_is_rejected_without_a_retry():
    network = FakeNetwork(b"not http\r\n\r\n", http_response())
    with pytest.raises(PageFetchError, match="not valid HTTP"):
        transport(network).request(POSTING, PUBLIC_IP, timeout=5, max_bytes=100)
    assert len(network.dialed) == 1


@pytest.mark.parametrize(
    "limits",
    [
        {"dns_timeout": 0},
        {"dns_timeout": 6},
        {"request_interval": 0.5},
        {"max_attempts": 0},
        {"max_attempts": 3},
    ],
)
def test_transport_limits_cannot_be_loosened(limits):
    with pytest.raises(ValueError):
        PinnedHTTPSTransport(**limits)


def test_open_tcp_dials_an_ip_literal_without_any_dns_lookup():
    # The autouse fixture fails the test if getaddrinfo or create_connection runs.
    with socket.create_server(("127.0.0.1", 0)) as listener:
        port = listener.getsockname()[1]
        connection = open_tcp("127.0.0.1", port, 1)
        try:
            assert connection.getpeername() == ("127.0.0.1", port)
        finally:
            connection.close()
