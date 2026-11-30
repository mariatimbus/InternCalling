"""Exercise the career URL and fixture fetch boundary without network I/O."""

from datetime import UTC
from unittest.mock import patch

import pytest

from opportunity_api.ingestion.sources.url_verification import (
    CareerPageFetcher,
    CareerURLPolicy,
    FixtureResponse,
    FixtureTransport,
    PageFetchError,
    URLVerificationError,
    VerifiedPage,
)

HOST = "careers.example"
ORIGIN = f"https://{HOST}"
LISTING = f"{ORIGIN}/acme/openings/"
POSTING = f"{LISTING}intern-124"
ROBOTS = f"{ORIGIN}/robots.txt"
PUBLIC_IP = "93.184.216.34"
ALLOWED_ROBOTS = FixtureResponse(b"", status=404)
VALID_POSTING = FixtureResponse(b"synthetic career page")


@pytest.fixture
def policy():
    return CareerURLPolicy(HOST, "/acme/openings/", "/acme/openings/")


def transport_for(*, robots=ALLOWED_ROBOTS, posting=VALID_POSTING):
    return FixtureTransport({HOST: PUBLIC_IP}, {ROBOTS: robots, POSTING: posting})


def test_valid_official_posting_url(policy):
    assert policy.listing_url == LISTING
    assert policy.posting_url(POSTING) == POSTING
    assert policy.posting_url("intern-124", base=LISTING) == POSTING
    assert policy.posting_url("/acme/openings/intern-124", base=LISTING) == POSTING
    assert policy.posting_url(f"https://{HOST.upper()}:443/acme/openings/intern-124") == POSTING
    assert policy.posting_id(POSTING) == "intern-124"


@pytest.mark.parametrize(
    "candidate",
    [
        "https://unapproved.example/acme/openings/intern",
        "https://careers.example.unapproved.example/acme/openings/intern",
        "https://fake.careers.example/acme/openings/intern",
        "https://careers.example./acme/openings/intern",
        "https://careers.example@unapproved.example/acme/openings/intern",
        "https://user:password@careers.example/acme/openings/intern",
        "http://careers.example/acme/openings/intern",
        f"{ORIGIN}:8443/acme/openings/intern",
        f"{ORIGIN}:/acme/openings/intern",
        f"{ORIGIN}/another-tenant/openings/intern",
        f"{ORIGIN}/acme/openings-and-more/intern",
        f"{ORIGIN}/acme/openings/intern/details",
        f"{ORIGIN}/acme/openings/../intern",
        f"{ORIGIN}/acme/openings/./intern",
        f"{ORIGIN}/acme/openings/%2Fintern",
        f"{ORIGIN}/acme/openings/\\intern",
        f"{ORIGIN}/acme/openings//intern",
        f"{POSTING}?id=123",
        f"{POSTING}#",
        f"\t{POSTING}",
        POSTING + "\n",
        LISTING,
        f"//{HOST}/acme/openings/intern",
    ],
)
def test_unapproved_posting_url_fails_before_fixture_access(policy, candidate):
    transport = transport_for()
    fetcher = CareerPageFetcher(policy, transport)

    with (
        patch.object(transport, "resolve") as resolve,
        patch.object(transport, "request") as request,
        pytest.raises(URLVerificationError),
    ):
        fetcher.fetch_posting(candidate)

    resolve.assert_not_called()
    request.assert_not_called()


@pytest.mark.parametrize("link", ["../openings/intern-124", f"//{HOST}/acme/openings/intern-124"])
def test_rejects_ambiguous_relative_links_before_join(policy, link):
    with pytest.raises(URLVerificationError):
        policy.posting_url(link, base=LISTING)


@pytest.mark.parametrize(
    "address",
    [
        "not-an-ip",
        "10.0.0.1",
        "100.64.0.1",
        "127.0.0.1",
        "169.254.1.1",
        "192.0.2.1",
        "224.0.0.1",
        "240.0.0.1",
        "::1",
        "::ffff:127.0.0.1",
        "fe80::1",
        "fec0::1",
        "ff02::1",
    ],
)
def test_unsafe_destinations_are_rejected_before_robots_request(policy, address):
    transport = FixtureTransport({HOST: address}, {ROBOTS: ALLOWED_ROBOTS})
    fetcher = CareerPageFetcher(policy, transport)

    with patch.object(transport, "request") as request, pytest.raises(URLVerificationError):
        fetcher.fetch_posting(POSTING)

    request.assert_not_called()


def test_each_request_uses_its_checked_address_without_resolving_again(policy):
    transport = transport_for()
    fetcher = CareerPageFetcher(policy, transport)

    with (
        patch.object(transport, "resolve", wraps=transport.resolve) as resolve,
        patch.object(transport, "request", wraps=transport.request) as request,
    ):
        page = fetcher.fetch_posting(POSTING)

    assert resolve.call_count == 2
    assert [call.args for call in request.call_args_list] == [
        (ROBOTS, PUBLIC_IP),
        (POSTING, PUBLIC_IP),
    ]
    assert page.url == POSTING
    assert page.text == "synthetic career page"
    assert page.fetched_at.tzinfo is UTC


def test_private_destination_after_robots_does_not_reach_posting(policy):
    transport = transport_for()
    fetcher = CareerPageFetcher(policy, transport)

    with (
        patch.object(transport, "resolve", side_effect=[PUBLIC_IP, "127.0.0.1"]),
        patch.object(transport, "request", wraps=transport.request) as request,
        pytest.raises(URLVerificationError),
    ):
        fetcher.fetch_posting(POSTING)

    assert [call.args for call in request.call_args_list] == [(ROBOTS, PUBLIC_IP)]


@pytest.mark.parametrize("status", [301, 302, 307, 308])
def test_redirect_produces_no_verified_page_or_followup_request(policy, status):
    transport = transport_for(posting=FixtureResponse(b"", status=status))
    fetcher = CareerPageFetcher(policy, transport)

    with (
        patch.object(transport, "request", wraps=transport.request) as request,
        pytest.raises(PageFetchError, match="unsupported status"),
    ):
        fetcher.fetch_posting(POSTING)

    assert [call.args[0] for call in request.call_args_list] == [ROBOTS, POSTING]


@pytest.mark.parametrize(
    "robots",
    [
        FixtureResponse(b"User-agent: *\nDisallow: /acme/openings/"),
        FixtureResponse(b"", status=302),
        FixtureResponse(b"", status=403),
        FixtureResponse(b"", status=429),
    ],
)
def test_robots_denial_or_unavailable_policy_stops_before_posting(policy, robots):
    transport = transport_for(robots=robots)
    fetcher = CareerPageFetcher(policy, transport)

    with (
        patch.object(transport, "request", wraps=transport.request) as request,
        pytest.raises(PageFetchError, match="robots policy"),
    ):
        fetcher.fetch_posting(POSTING)

    assert [call.args[0] for call in request.call_args_list] == [ROBOTS]


def test_timeout_and_response_size_budget(policy):
    transport = transport_for(posting=FixtureResponse(b"slow", elapsed=1.0))
    with pytest.raises(TimeoutError):
        CareerPageFetcher(policy, transport, timeout=0.5).fetch_posting(POSTING)

    transport = transport_for(posting=FixtureResponse(b"too big"))
    with pytest.raises(PageFetchError, match="size limit"):
        CareerPageFetcher(policy, transport, max_bytes=2).fetch_posting(POSTING)


def test_candidate_cannot_claim_fetch_proof(policy):
    with pytest.raises(TypeError, match="must be issued"):
        VerifiedPage(POSTING, "unfetched candidate", _proof=True)
    with pytest.raises(TypeError, match="fixture or the pinned HTTPS transport"):
        CareerPageFetcher(policy, object())
