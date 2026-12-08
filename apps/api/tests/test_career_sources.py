"""Exercise the career-page pilot with synthetic HTML and in-memory transport."""

import json
from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from opportunity_api.ingestion.models import RawOpportunity
from opportunity_api.ingestion.normalize import normalize
from opportunity_api.ingestion.persistence import OpportunityStore
from opportunity_api.ingestion.prefetch import prefetch
from opportunity_api.ingestion.registry import build_registry
from opportunity_api.ingestion.report import IngestionError
from opportunity_api.ingestion.runner import IngestionRunner
from opportunity_api.ingestion.smoke import FixtureAdapter
from opportunity_api.ingestion.sources.careers import CareerPageAdapter
from opportunity_api.ingestion.sources.url_verification import (
    CareerPageFetcher,
    CareerURLPolicy,
    FixtureResponse,
    FixtureTransport,
)
from opportunity_api.ingestion.validate import validate
from opportunity_api.models import IngestionSourceState, Opportunity

HOST = "careers.example"
ORIGIN = f"https://{HOST}"
LISTING_PATH = "/acme/openings"
POSTING_PREFIX = "/acme/jobs/"
SOURCE = "careers.acme"
EMPLOYER = "Acme Robotics"


def posting_url(slug):
    return f"{ORIGIN}{POSTING_PREFIX}{slug}"


def posting(slug="robotics", **fields):
    return {
        "@context": "https://schema.org",
        "@type": "JobPosting",
        "url": posting_url(slug),
        "title": "Robotics Engineering Intern",
        "hiringOrganization": {"name": EMPLOYER},
        **fields,
    }


def json_ld(payload):
    return f'<script type="application/ld+json">{json.dumps(payload)}</script>'


def listing(*slugs):
    return "".join(f'<a href="{POSTING_PREFIX}{slug}">Job</a>' for slug in slugs)


def pilot(listing_html, pages, *, robots="", identifier="acme", max_postings=20, employer=EMPLOYER):
    policy = CareerURLPolicy(
        hostname=HOST, listing_path=LISTING_PATH, posting_prefix=POSTING_PREFIX
    )
    responses = {
        f"{ORIGIN}{LISTING_PATH}": FixtureResponse(listing_html.encode()),
        f"{ORIGIN}/robots.txt": FixtureResponse(robots.encode()),
    }
    for slug, page in pages.items():
        response = FixtureResponse(page.encode()) if isinstance(page, str) else page
        responses[posting_url(slug)] = response
    transport = FixtureTransport(destinations={HOST: "93.184.216.34"}, responses=responses)
    return CareerPageAdapter(
        identifier, employer, CareerPageFetcher(policy, transport), max_postings=max_postings
    )


@pytest.fixture(autouse=True)
def block_network(monkeypatch):
    def forbidden(*_args, **_kwargs):
        pytest.fail("career fixtures must run without network access")

    monkeypatch.setattr("socket.getaddrinfo", forbidden)
    monkeypatch.setattr("socket.create_connection", forbidden)


@pytest.mark.parametrize("shape", ["object", "array", "graph"])
def test_structured_posting_maps_into_c3(shape):
    payload = posting(
        description="<p>Prototype <b>robotics</b> software.</p>",
        identifier={"@type": "PropertyValue", "value": "robotics"},
        jobLocation={
            "@type": "Place",
            "address": {"addressLocality": "Berlin", "addressCountry": "Germany"},
        },
        datePosted="2026-01-02",
        validThrough="2030-03-04T12:00:00+01:00",
    )
    organization = {"@type": "Organization", "name": EMPLOYER}
    if shape == "array":
        payload = [organization, payload]
    if shape == "graph":
        payload = {"@context": "https://schema.org", "@graph": [organization, payload]}
    adapter = pilot(listing("robotics"), {"robotics": json_ld(payload)})

    started_at = datetime.now(UTC)
    (raw,) = adapter.fetch()
    assert raw.source == SOURCE
    assert raw.source_id == "robotics"
    assert raw.source_url == posting_url("robotics")
    assert raw.organization == EMPLOYER
    assert raw.title == "Robotics Engineering Intern"
    assert raw.posted_at == datetime(2026, 1, 2, tzinfo=UTC)
    assert started_at <= raw.fetched_at <= datetime.now(UTC)
    assert raw.degree_level_raw is None
    assert raw.study_year_raw is None

    normalized = validate(normalize(raw))
    assert normalized.location == "Berlin, Germany"
    assert normalized.description == "Prototype robotics software."
    assert normalized.deadline == datetime(2030, 3, 4, 11, tzinfo=UTC)


def test_missing_optional_fields_remain_unknown():
    adapter = pilot(listing("robotics"), {"robotics": json_ld(posting())})
    (raw,) = adapter.fetch()
    assert raw.location is None
    assert raw.description is None
    assert raw.posted_at is None
    assert raw.deadline_raw is None
    assert raw.degree_level_raw is None
    assert raw.study_year_raw is None


@pytest.mark.parametrize("evidence", ["canonical", "identifier"])
def test_individual_posting_can_be_verified_without_json_ld_url(evidence):
    payload = posting()
    payload.pop("url")
    canonical = ""
    if evidence == "canonical":
        canonical = f'<link rel="canonical" href="{posting_url("robotics")}">'
    else:
        payload["identifier"] = "robotics"
    adapter = pilot(listing("robotics"), {"robotics": canonical + json_ld(payload)})

    (raw,) = adapter.fetch()
    assert raw.source_url == posting_url("robotics")
    assert raw.source_id == "robotics"


@pytest.mark.parametrize(
    "html",
    [
        '<script type="application/ld+json">{"@type": "JobPosting",broken</script>',
        f"<!-- {json_ld(posting())} -->",
        f'<script data-type="application/ld+json">{json.dumps(posting())}</script>',
        json_ld({key: value for key, value in posting().items() if key != "url"}),
        json_ld(posting()).replace('"url": ', f'"url": "{posting_url("another-job")}", "url": ', 1),
        json_ld(posting(hiringOrganization={"name": "Another Employer"})),
        json_ld(posting(hiringOrganization=None)),
        json_ld(posting(url=posting_url("another-job"))),
        json_ld(posting(identifier={"@type": "PropertyValue", "value": "other-id"})),
        json_ld(posting(url=None)),
        json_ld([posting(), posting("another-job")]),
        '<link rel="canonical" href="https://careers.example.deceptive.example/acme/jobs/robotics">'
        + json_ld(posting()),
        f'<link rel="canonical" href="{posting_url("another-job")}">' + json_ld(posting()),
        json_ld(posting(description=float("nan"))),
    ],
)
def test_malformed_or_conflicting_pages_cannot_yield_a_record(html):
    adapter = pilot(listing("robotics"), {"robotics": html})
    with pytest.raises(IngestionError):
        next(iter(adapter.fetch()))


def test_unsupported_html_base_cannot_corroborate_relative_canonical():
    payload = posting()
    payload.pop("url")
    detail = (
        '<base href="https://unapproved.example/acme/jobs/">'
        '<link rel="canonical" href="robotics">' + json_ld(payload)
    )
    adapter = pilot(listing("robotics"), {"robotics": detail})
    with pytest.raises(IngestionError):
        next(iter(adapter.fetch()))


def test_listing_deduplicates_links_and_skips_candidates_outside_approved_paths(monkeypatch):
    listing_html = listing("robotics", "robotics") + (
        '<a href="https://unapproved.example/acme/jobs/wrong">External</a>'
        '<a href="/another-tenant/jobs/wrong">Wrong tenant</a>'
    )
    adapter = pilot(listing_html, {"robotics": json_ld(posting())})
    requests = []
    request = FixtureTransport.request

    def record_request(transport, url, *args, **kwargs):
        requests.append(url)
        return request(transport, url, *args, **kwargs)

    monkeypatch.setattr(FixtureTransport, "request", record_request)

    assert [raw.source_id for raw in adapter.fetch()] == ["robotics"]
    assert requests == [f"{ORIGIN}/robots.txt", f"{ORIGIN}{LISTING_PATH}", posting_url("robotics")]


def test_candidate_cannot_bypass_fetch_via_a_raw_mapping_or_record(db_factory):
    candidate = {
        "source": SOURCE,
        "source_id": "robotics",
        "source_url": posting_url("robotics"),
        "title": "Robotics Engineering Intern",
        "organization": EMPLOYER,
        "location": "Berlin, Germany",
        "verified": True,
    }
    adapter = pilot(listing("robotics"), {})
    with pytest.raises(ValueError, match="verified page fetch"):
        adapter.parse_record(candidate)

    with db_factory() as session:
        runner = IngestionRunner(OpportunityStore(session), dry_run=True)
        report = runner.run([FixtureAdapter(SOURCE, [candidate, RawOpportunity(**candidate)])])
        source = report.source(SOURCE)
        assert source.failed == 2
        assert source.accepted == source.would_create == 0
        assert {issue.code for issue in report.issues} == {"career_verification_required"}
        assert session.scalar(select(Opportunity)) is None


def test_verified_posting_reaches_dry_run_via_prefetch_and_c3(db_factory):
    payload = posting(jobLocation={"address": {"addressCountry": "Germany"}})
    adapter = pilot(listing("robotics"), {"robotics": json_ld(payload)})
    with db_factory() as session:
        runner = IngestionRunner(OpportunityStore(session), dry_run=True)
        report = runner.run(prefetch([adapter]))
        source = report.source(SOURCE)
        assert report.failed_sources == []
        assert source.accepted == source.would_create == 1
        assert source.created == 0
        assert session.scalar(select(Opportunity)) is None
        assert {issue.code for issue in report.issues if issue.stage == "freshness"} == {
            "career_listing_partial",
            "official_posting_present",
        }

        # Verified evidence cannot survive a round trip through candidate input.
        (verified,) = adapter.fetch()
        modified = verified.model_copy(update={"source_url": posting_url("other-job")})
        forged = runner.run([FixtureAdapter(SOURCE, [verified.model_dump(), modified])])
        assert forged.source(SOURCE).would_create == 0
        assert forged.source(SOURCE).failed == 2


@pytest.mark.parametrize(
    ("field", "replacement"),
    [("url", posting_url("other-job")), ("source_id", "other-job"), ("organization", "Other")],
)
def test_c3_hook_cannot_override_verified_posting_identity(db_factory, field, replacement):
    payload = posting(jobLocation={"address": {"addressCountry": "Germany"}})
    adapter = pilot(listing("robotics"), {"robotics": json_ld(payload)})

    def rewrite_identity(raw):
        return {**normalize(raw), field: replacement}

    with db_factory() as session:
        runner = IngestionRunner(
            OpportunityStore(session), dry_run=True, normalizer=rewrite_identity
        )
        report = runner.run([adapter])
        assert report.source(SOURCE).would_create == 0
        assert report.source(SOURCE).failed == 1
        assert {issue.code for issue in report.issues if issue.stage != "freshness"} == {
            "career_identity_changed"
        }


def test_employer_with_a_lower_case_legal_form_still_passes_identity_check(db_factory):
    # Reviewer finding on #185: normalization now writes "acme robotics gmbh" as
    # "acme robotics GmbH". That is the normalizer's own cleanup, not a forged identity,
    # so the verified posting must still be accepted.
    employer = "acme robotics gmbh"
    payload = posting(
        jobLocation={"address": {"addressCountry": "Germany"}},
        hiringOrganization={"name": employer},
    )
    adapter = pilot(listing("robotics"), {"robotics": json_ld(payload)}, employer=employer)
    with db_factory() as session:
        report = IngestionRunner(OpportunityStore(session), dry_run=True).run([adapter])
        assert report.source(SOURCE).would_create == 1
        assert "career_identity_changed" not in {issue.code for issue in report.issues}


def test_pilot_is_absent_from_default_registry_and_apply_is_rejected(db_factory, monkeypatch):
    assert all(not name.startswith("careers.") for name in build_registry().names())
    payload = posting(jobLocation={"address": {"addressCountry": "Germany"}})
    adapter = pilot(listing("robotics"), {"robotics": json_ld(payload)})

    def forbidden(*_args, **_kwargs):
        pytest.fail("apply must reject the pilot before fetching")

    monkeypatch.setattr(FixtureTransport, "request", forbidden)
    with db_factory() as session:
        report = IngestionRunner(OpportunityStore(session, publish=True)).run([adapter])
        assert report.failed_sources == [SOURCE]
        assert report.source(SOURCE).created == 0
        assert session.scalar(select(Opportunity)) is None


def test_malformed_sibling_and_timeout_preserve_valid_postings_and_later_sources(db_factory):
    payload = posting(jobLocation={"address": {"addressCountry": "Germany"}})
    adapter = pilot(
        listing("broken", "slow", "robotics"),
        {
            "broken": '<script type="application/ld+json">{nope}</script>',
            "slow": FixtureResponse(b"", elapsed=999),
            "robotics": json_ld(payload),
        },
    )
    second_payload = {**payload, "url": posting_url("vision")}
    second = pilot(listing("vision"), {"vision": json_ld(second_payload)}, identifier="second")

    with db_factory() as session:
        runner = IngestionRunner(OpportunityStore(session), dry_run=True)
        report = runner.run([adapter, second])
        assert report.failed_sources == [SOURCE]
        assert report.source(SOURCE).source_failures == 1
        assert report.source(SOURCE).would_create == 1
        assert report.source("careers.second").would_create == 1
        assert {issue.code for issue in report.issues if issue.source == SOURCE} >= {
            "official_timeout",
            "official_response_unverified",
        }


def test_robots_denial_produces_no_candidate():
    adapter = pilot(
        listing("robotics"),
        {"robotics": json_ld(posting())},
        robots="User-agent: *\nDisallow: /acme/jobs/\n",
    )
    with pytest.raises(IngestionError):
        next(iter(adapter.fetch()))


def test_incomplete_listing_never_uses_a_freshness_snapshot(db_factory, monkeypatch):
    payload = posting(jobLocation={"address": {"addressCountry": "Germany"}})
    adapter = pilot(
        listing("robotics", "over-budget"),
        {"robotics": json_ld(payload)},
        max_postings=1,
    )

    def forbidden(*_args, **_kwargs):
        pytest.fail("bounded career discovery cannot assess source freshness")

    monkeypatch.setattr("opportunity_api.ingestion.runner.FreshnessTracker.assess", forbidden)
    with db_factory() as session:
        runner = IngestionRunner(OpportunityStore(session), dry_run=True, track_freshness=True)
        report = runner.run([adapter])
        source = report.source(SOURCE)
        assert source.would_create == 1
        assert report.failed_sources == [SOURCE]
        assert source.seen == source.missing == source.inactivated == 0
        assert session.scalar(select(IngestionSourceState)) is None


@pytest.mark.parametrize("status", [403, 404, 410, 429, 503])
def test_http_status_is_reported_without_inferring_official_closure(db_factory, status):
    body = json_ld(posting(applicationStatus="closed", description="untrusted-detail"))
    adapter = pilot(listing("robotics"), {"robotics": FixtureResponse(body.encode(), status)})
    with db_factory() as session:
        runner = IngestionRunner(OpportunityStore(session), dry_run=True, track_freshness=True)
        report = runner.run([adapter])
        source = report.source(SOURCE)
        assert source.would_create == source.missing == source.inactivated == 0
        assert "untrusted-detail" not in json.dumps(report.to_dict())
        code = "official_network_failure" if status == 503 else f"official_http_{status}"
        assert {issue.code for issue in report.issues if issue.stage == "freshness"} == {
            "career_listing_partial",
            code,
        }


@pytest.mark.parametrize(
    ("fields", "code", "proposal_count"),
    [
        ({"applicationStatus": "open"}, "official_posting_active", 1),
        ({"applicationStatus": "closed"}, "official_posting_closed", 0),
        (
            {"applicationStatus": "open", "validThrough": "2020-01-01"},
            "official_deadline_expired",
            1,
        ),
        ({"validThrough": "date unknown"}, "official_posting_present", 1),
        (
            {"applicationStatus": "closed", "url": posting_url("other")},
            "official_response_unverified",
            0,
        ),
    ],
)
def test_only_verified_identity_provides_open_or_closed_evidence(
    db_factory, fields, code, proposal_count
):
    detail = json_ld(posting(jobLocation={"address": {"addressCountry": "Germany"}}, **fields))
    adapter = pilot(listing("robotics"), {"robotics": detail})
    with db_factory() as session:
        runner = IngestionRunner(OpportunityStore(session), dry_run=True, track_freshness=True)
        report = runner.run(prefetch([adapter]))
        assert {issue.code for issue in report.issues if issue.stage == "freshness"} == {
            "career_listing_partial",
            code,
        }
        source = report.source(SOURCE)
        assert source.would_create == proposal_count
        assert source.missing == source.inactivated == 0
        assert session.scalar(select(Opportunity)) is None


def test_network_error_classification_omits_raw_exception(db_factory, monkeypatch):
    adapter = pilot(listing("robotics"), {})
    request = FixtureTransport.request

    def broken_network(transport, url, *args, **kwargs):
        if url == posting_url("robotics"):
            raise ConnectionError("private-fixture-message")
        return request(transport, url, *args, **kwargs)

    monkeypatch.setattr(FixtureTransport, "request", broken_network)
    with db_factory() as session:
        runner = IngestionRunner(OpportunityStore(session), dry_run=True)
        report = runner.run([adapter])
        assert any(issue.code == "official_network_failure" for issue in report.issues)
        assert "private-fixture-message" not in json.dumps(report.to_dict())


@pytest.mark.parametrize(
    ("status", "outcome"), [(404, "review"), (410, "review"), (403, "warning"), (429, "warning")]
)
def test_withdrawn_page_needs_review_while_refused_access_is_a_failed_observation(
    db_factory, status, outcome
):
    adapter = pilot(listing("robotics"), {"robotics": FixtureResponse(b"", status)})
    with db_factory() as session:
        report = IngestionRunner(OpportunityStore(session), dry_run=True).run([adapter])
    (issue,) = [issue for issue in report.issues if issue.code == f"official_http_{status}"]
    assert issue.outcome == outcome
    assert report.source(SOURCE).inactivated == 0
