"""Manual search results must pass the fixture-only official posting path."""

import json
from urllib.parse import urlsplit

import pytest
from pydantic import ValidationError
from sqlalchemy import select

from opportunity_api.ingestion.config import ProviderConfig
from opportunity_api.ingestion.discovery import SearchCandidate, run_discovery
from opportunity_api.ingestion.persistence import OpportunityStore
from opportunity_api.ingestion.sources.careers import CareerPageAdapter
from opportunity_api.ingestion.sources.employers import Employer
from opportunity_api.ingestion.sources.url_verification import (
    CareerPageFetcher,
    CareerURLPolicy,
    FixtureResponse,
    FixtureTransport,
)
from opportunity_api.models import IngestionSourceState, Opportunity
from tests.test_career_sources import EMPLOYER, ORIGIN, SOURCE, json_ld, pilot, posting, posting_url
from tests.test_opportunities import make_opportunity

TITLE = "Robotics Engineering Intern"
LOCATION = "Berlin, Germany"
JOB_LOCATION = {
    "@type": "Place",
    "address": {"addressLocality": "Berlin", "addressCountry": "Germany"},
}
ATS_HOST = "job-boards.greenhouse.io"
ATS_ORIGIN = f"https://{ATS_HOST}"
ATS_URL = f"{ATS_ORIGIN}/acme/jobs/12345"
ATS_SOURCE = "greenhouse.acme"


@pytest.fixture(autouse=True)
def block_network(monkeypatch):
    def forbidden(*_args, **_kwargs):
        pytest.fail("manual search discovery must run without network access")

    monkeypatch.setattr("socket.getaddrinfo", forbidden)
    monkeypatch.setattr("socket.create_connection", forbidden)


def career_source(**fields):
    page = json_ld(posting(jobLocation=JOB_LOCATION, **fields))
    return pilot("", {"robotics": page})


def greenhouse(*, enabled=True):
    return Employer(
        name=EMPLOYER,
        provider="greenhouse",
        identifier="acme",
        careers_url=f"{ATS_ORIGIN}/acme",
        enabled=enabled,
    )


def provider_switches(*, greenhouse=True):
    return ProviderConfig(greenhouse=greenhouse, lever=True, smartrecruiters=True)


def ats_transport(*, url=ATS_URL, robots=b""):
    host = urlsplit(url).hostname
    page = json_ld(posting(url=url, jobLocation=JOB_LOCATION))
    return FixtureTransport(
        {host: "93.184.216.34"},
        {
            f"https://{host}/robots.txt": FixtureResponse(robots),
            url: FixtureResponse(page.encode()),
        },
    )


def record_requests(monkeypatch):
    requested = []
    request = FixtureTransport.request

    def record(transport, url, *args, **kwargs):
        requested.append(url)
        return request(transport, url, *args, **kwargs)

    monkeypatch.setattr(FixtureTransport, "request", record)
    return requested


def test_official_fields_enter_c3_and_search_metadata_stays_out(db_factory, monkeypatch):
    candidate = SearchCandidate(
        url=posting_url("robotics"),
        source="manual-worksheet",
        query="misleading-search-title",
        employer_hint="misleading-employer",
    )
    adapter = career_source(description="<p>Prototype <b>robotics</b> software.</p>")
    requested = record_requests(monkeypatch)
    verified = []
    preview = OpportunityStore.preview

    def record(store, opportunity):
        verified.append(opportunity)
        return preview(store, opportunity)

    monkeypatch.setattr(OpportunityStore, "preview", record)

    with db_factory() as session:
        report = run_discovery(session, [candidate], career_sources=[adapter])
        assert not report.issues
        assert report.ingestion.dry_run
        assert report.ingestion.source(SOURCE).would_create == 1
        assert requested == [f"{ORIGIN}/robots.txt", candidate.url]
        assert session.scalar(select(Opportunity)) is None

    (opportunity,) = verified
    assert opportunity.title == TITLE
    assert opportunity.description == "Prototype robotics software."
    assert opportunity.location == LOCATION
    assert opportunity.organization == EMPLOYER
    assert opportunity.source == SOURCE
    assert opportunity.url == candidate.url
    payload = json.dumps(report.ingestion.to_dict())
    assert candidate.query not in payload
    assert candidate.employer_hint not in payload


@pytest.mark.parametrize("field", ["verified", "_verified_fields", "title", "snippet"])
def test_candidate_model_rejects_opportunity_fields_and_forged_evidence(field):
    with pytest.raises(ValidationError):
        SearchCandidate.model_validate({"url": posting_url("robotics"), field: "forged"})


def test_raw_mapping_with_forged_evidence_stays_out_of_runner(db_factory, monkeypatch):
    adapter = career_source()
    requested = record_requests(monkeypatch)
    candidate = {
        "url": posting_url("robotics"),
        "source": SOURCE,
        "title": TITLE,
        "verified": True,
    }
    with db_factory() as session:
        report = run_discovery(session, [candidate], career_sources=[adapter])
        assert [(issue.row, issue.code) for issue in report.issues] == [(1, "invalid_candidate")]
        assert report.ingestion.totals().fetched == 0
        assert session.scalar(select(Opportunity)) is None
    assert requested == []


@pytest.mark.parametrize(
    "url",
    [
        "https://external.example/acme/jobs/robotics",
        "https://careers.example.deceptive.example/acme/jobs/robotics",
        f"{ORIGIN}/other-employer/jobs/robotics",
        "https://careers.example/acme/jobs/robotics/details",
    ],
)
def test_unapproved_urls_are_rejected_before_transport(db_factory, monkeypatch, url):
    adapter = career_source()
    requested = record_requests(monkeypatch)
    with db_factory() as session:
        report = run_discovery(session, [SearchCandidate(url=url)], career_sources=[adapter])
        assert [(issue.row, issue.code) for issue in report.issues] == [(1, "unapproved_url")]
        assert report.ingestion.totals().fetched == 0
    assert requested == []


def test_overlapping_policies_are_ambiguous_and_never_fetch(db_factory, monkeypatch):
    first = career_source()
    second = pilot("", {}, identifier="another")
    requested = record_requests(monkeypatch)
    with db_factory() as session:
        report = run_discovery(
            session, [SearchCandidate(url=posting_url("robotics"))], career_sources=[first, second]
        )
        assert [(issue.row, issue.code) for issue in report.issues] == [(1, "ambiguous_policy")]
    assert requested == []


def test_duplicate_url_does_not_request_the_same_page_twice(db_factory, monkeypatch):
    adapter = career_source()
    requested = record_requests(monkeypatch)
    candidates = [
        SearchCandidate(url=posting_url("robotics")),
        SearchCandidate(url="https://CAREERS.EXAMPLE:443/acme/jobs/robotics"),
    ]
    with db_factory() as session:
        report = run_discovery(session, candidates, career_sources=[adapter])
        assert [(issue.row, issue.code) for issue in report.issues] == [(2, "duplicate_candidate")]
        assert report.ingestion.source(SOURCE).would_create == 1
    assert requested == [f"{ORIGIN}/robots.txt", posting_url("robotics")]


@pytest.mark.parametrize(
    ("employer_enabled", "provider_enabled", "url"),
    [
        (False, True, ATS_URL),
        (True, False, ATS_URL),
        (True, True, f"{ATS_ORIGIN}/other-tenant/jobs/12345"),
        (True, True, f"{ATS_ORIGIN}/acme/12345"),
        (True, True, f"{ATS_ORIGIN}/acme/jobs/not-a-provider-id"),
        (True, True, "https://job-boards.greenhouse.io.example/acme/jobs/12345"),
    ],
)
def test_ats_requires_an_enabled_provider_and_exact_company_path(
    db_factory, monkeypatch, employer_enabled, provider_enabled, url
):
    requested = record_requests(monkeypatch)
    with db_factory() as session:
        report = run_discovery(
            session,
            [SearchCandidate(url=url, employer_hint=EMPLOYER)],
            ats_transport=ats_transport(),
            employers=[greenhouse(enabled=employer_enabled)],
            providers=provider_switches(greenhouse=provider_enabled),
        )
        assert [(issue.row, issue.code) for issue in report.issues] == [(1, "unapproved_url")]
        assert report.ingestion.totals().fetched == 0
    assert requested == []


@pytest.mark.parametrize(
    ("provider", "host", "region", "path"),
    [
        ("greenhouse", ATS_HOST, "global", "/acme/jobs/12345"),
        ("lever", "jobs.lever.co", "global", "/acme/00000000-0000-0000-0000-000000000000"),
        ("lever", "jobs.eu.lever.co", "eu", "/acme/00000000-0000-0000-0000-000000000000"),
        ("smartrecruiters", "jobs.smartrecruiters.com", "global", "/acme/12345"),
        ("ashby", "jobs.ashbyhq.com", "global", "/acme/00000000-0000-0000-0000-000000000000"),
    ],
)
def test_ats_uses_official_source_and_checks_robots(
    db_factory, monkeypatch, provider, host, region, path
):
    origin = f"https://{host}"
    url = origin + path
    employer = Employer(
        name=EMPLOYER,
        provider=provider,
        identifier="acme",
        careers_url=f"{origin}/acme",
        region=region,
        enabled=True,
    )
    providers = ProviderConfig(greenhouse=True, lever=True, smartrecruiters=True, ashby=True)
    candidates = [SearchCandidate(url=url, source="search-results")]
    if provider == "lever":
        other_host = "jobs.lever.co" if region == "eu" else "jobs.eu.lever.co"
        candidates.append(SearchCandidate(url=f"https://{other_host}{path}"))

    requested = record_requests(monkeypatch)
    with db_factory() as session:
        report = run_discovery(
            session,
            candidates,
            ats_transport=ats_transport(url=url),
            employers=[employer],
            providers=providers,
        )
        expected_issues = [(2, "unapproved_url")] if provider == "lever" else []
        assert [(issue.row, issue.code) for issue in report.issues] == expected_issues
        assert report.ingestion.source(employer.source_name).would_create == 1
        assert session.scalar(select(Opportunity)) is None
    assert requested == [f"{origin}/robots.txt", url]


def test_direct_policy_cannot_bypass_disabled_ats_provider(db_factory, monkeypatch):
    transport = ats_transport()
    policy = CareerURLPolicy(ATS_HOST, "/acme", "/acme/jobs/")
    direct = CareerPageAdapter("acme", EMPLOYER, CareerPageFetcher(policy, transport))
    requested = record_requests(monkeypatch)
    with db_factory() as session:
        report = run_discovery(
            session,
            [SearchCandidate(url=ATS_URL)],
            career_sources=[direct],
            ats_transport=transport,
            employers=[greenhouse()],
            providers=provider_switches(greenhouse=False),
        )
        assert [(issue.row, issue.code) for issue in report.issues] == [(1, "unapproved_url")]
        assert report.ingestion.totals().fetched == 0
    assert requested == []


def test_failed_fetch_and_robots_denial_leave_later_sources_usable(db_factory):
    first = pilot("", {})
    second = pilot(
        "",
        {"vision": json_ld(posting("vision", jobLocation=JOB_LOCATION))},
        identifier="another",
    )
    # The two direct adapters represent the same listing policy, so test isolation
    # with an unverified direct posting and a usable ATS posting in a single run.
    candidates = [SearchCandidate(url=posting_url("missing")), SearchCandidate(url=ATS_URL)]
    with db_factory() as session:
        report = run_discovery(
            session,
            candidates,
            career_sources=[first],
            ats_transport=ats_transport(),
            employers=[greenhouse()],
            providers=provider_switches(),
        )
        assert [(issue.row, issue.code) for issue in report.issues] == [
            (1, "fetch_or_verification_failed")
        ]
        assert report.ingestion.source(SOURCE).source_failures == 1
        assert report.ingestion.source(ATS_SOURCE).would_create == 1

        report = run_discovery(
            session,
            [SearchCandidate(url=ATS_URL), SearchCandidate(url=posting_url("vision"))],
            career_sources=[second],
            ats_transport=ats_transport(robots=b"User-agent: *\nDisallow: /\n"),
            employers=[greenhouse()],
            providers=provider_switches(),
        )
        assert [(issue.row, issue.code) for issue in report.issues] == [
            (1, "fetch_or_verification_failed")
        ]
        assert report.ingestion.source(ATS_SOURCE).source_failures == 1
        assert report.ingestion.source("careers.another").would_create == 1


def test_incomplete_ats_search_never_changes_freshness(db_factory, monkeypatch):
    existing = make_opportunity(
        title=TITLE,
        source=ATS_SOURCE,
        source_id="previous-job",
        url=f"{ATS_ORIGIN}/acme/jobs/4444",
        location=LOCATION,
        missing_runs=2,
    )

    def forbidden(*_args, **_kwargs):
        pytest.fail("partial search observations cannot assess source freshness")

    monkeypatch.setattr("opportunity_api.ingestion.runner.FreshnessTracker.assess", forbidden)
    with db_factory() as session:
        session.add(existing)
        session.commit()
        report = run_discovery(
            session,
            [SearchCandidate(url=ATS_URL)],
            ats_transport=ats_transport(),
            employers=[greenhouse()],
            providers=provider_switches(),
        )
        session.refresh(existing)
        assert existing.is_active and existing.missing_runs == 2
        assert existing.last_checked_on is None
        assert session.get(IngestionSourceState, ATS_SOURCE) is None
        source = report.ingestion.source(ATS_SOURCE)
        assert source.would_create == 1
        assert source.seen == source.missing == source.inactivated == 0
        assert {issue.code for issue in report.ingestion.issues if issue.stage == "freshness"} == {
            "search_observations_partial",
            "official_posting_present",
        }


def test_search_records_explicit_closure_without_inactivating_existing_row(db_factory):
    existing = make_opportunity(
        title=TITLE,
        organization=EMPLOYER,
        source=SOURCE,
        source_id="robotics",
        url=posting_url("robotics"),
        location=LOCATION,
        missing_runs=2,
    )
    with db_factory() as session:
        session.add(existing)
        session.commit()
        report = run_discovery(
            session,
            [SearchCandidate(url=existing.url)],
            career_sources=[career_source(applicationStatus="closed")],
        )
        assert not report.issues
        assert {issue.code for issue in report.ingestion.issues if issue.stage == "freshness"} == {
            "search_observations_partial",
            "official_posting_closed",
            "official_closure_would_inactivate",  # a prediction: dry runs write nothing
        }
        source = report.ingestion.source(SOURCE)
        assert source.would_update == source.missing == source.inactivated == 0
        session.refresh(existing)
        assert existing.is_active and existing.missing_runs == 2


def test_ambiguous_aggregator_overlap_is_reviewed_without_merging(db_factory):
    existing = make_opportunity(
        title=TITLE,
        organization=EMPLOYER,
        source="arbeitnow.arbeitnow",
        source_id="aggregated-robotics",
        url="https://www.arbeitnow.com/jobs/aggregated-robotics",
        location=LOCATION,
    )
    with db_factory() as session:
        session.add(existing)
        session.flush()
        stored_id = existing.id
        session.commit()
        report = run_discovery(
            session,
            [SearchCandidate(url=posting_url("robotics"))],
            career_sources=[career_source()],
        )
        assert any(
            issue.code == "possible_aggregator_duplicate" for issue in report.ingestion.issues
        )
        assert report.ingestion.source(SOURCE).review_required == 1
        (stored,) = session.scalars(select(Opportunity)).all()
        assert stored.id == stored_id
        assert stored.source == "arbeitnow.arbeitnow"
        assert stored.is_active


def test_aggregator_row_at_the_exact_official_url_would_be_promoted(db_factory):
    existing = make_opportunity(
        title=TITLE,
        organization=EMPLOYER,
        source="arbeitnow.arbeitnow",
        source_id="aggregated-robotics",
        url=posting_url("robotics"),
        location=LOCATION,
    )
    with db_factory() as session:
        session.add(existing)
        session.commit()
        stored_id = existing.id
        report = run_discovery(
            session,
            [SearchCandidate(url=posting_url("robotics"))],
            career_sources=[career_source()],
        )
        codes = {issue.code for issue in report.ingestion.issues}
        assert "official_source_promoted" in codes
        assert "possible_aggregator_duplicate" not in codes
        source = report.ingestion.source(SOURCE)
        assert (source.would_create, source.would_update) == (0, 1)
        # A dry run predicts the takeover but writes nothing.
        (stored,) = session.scalars(select(Opportunity)).all()
        assert (stored.id, stored.source, stored.source_id) == (
            stored_id,
            "arbeitnow.arbeitnow",
            "aggregated-robotics",
        )
        assert stored.is_active
