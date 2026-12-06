"""C6 coverage report and the synthetic baseline-versus-discovery comparison.

Every input here is invented. The checked-in snapshots under
``tests/fixtures/coverage`` show the exact output this scenario produces.
"""

import json
from pathlib import Path

import pytest

from opportunity_api.ingestion.config import ProviderConfig
from opportunity_api.ingestion.coverage_inventory import summarize_coverage
from opportunity_api.ingestion.coverage_report import (
    compare_runs,
    main,
    render_summary,
    summarize_run,
)
from opportunity_api.ingestion.discovery import SearchCandidate, run_discovery
from opportunity_api.ingestion.models import RawOpportunity
from opportunity_api.ingestion.persistence import OpportunityStore
from opportunity_api.ingestion.runner import IngestionRunner
from opportunity_api.ingestion.smoke import FixtureAdapter
from opportunity_api.ingestion.sources.employers import CareerEmployer, Employer
from opportunity_api.ingestion.sources.url_verification import FixtureResponse, FixtureTransport
from opportunity_api.models import Opportunity
from tests.test_career_sources import EMPLOYER, HOST, json_ld, pilot, posting, posting_url
from tests.test_opportunities import make_opportunity

SNAPSHOTS = Path(__file__).parent / "fixtures" / "coverage"
ATS_HOST = "job-boards.greenhouse.io"
LOCATION = "Berlin, Germany"
JOB_LOCATION = {"address": {"addressLocality": "Berlin", "addressCountry": "Germany"}}
DESCRIPTION = "Build Python software for industrial robots with the engineering team."


@pytest.fixture(autouse=True)
def block_network(monkeypatch):
    def forbidden(*_args, **_kwargs):
        pytest.fail("the coverage scenario must run without network access")

    monkeypatch.setattr("socket.getaddrinfo", forbidden)
    monkeypatch.setattr("socket.create_connection", forbidden)


def ats_url(job_id):
    return f"https://{ATS_HOST}/acme/jobs/{job_id}"


def ats_record(job_id, title, description=DESCRIPTION):
    return RawOpportunity(
        source="greenhouse.acme",
        source_id=job_id,
        source_url=ats_url(job_id),
        title=title,
        organization=EMPLOYER,
        description=description,
        location=LOCATION,
    )


def baseline_sources():
    """The existing C4/C5 feed: one known posting, one new posting, one out of scope."""
    records = [
        ats_record("100", "Software Engineering Intern"),
        ats_record("101", "Embedded Systems Intern"),
        ats_record("102", "Sales Intern", "Sell our products to new customers."),
    ]
    return [FixtureAdapter("greenhouse.acme", records)]


def seed_catalogue(session):
    """Same starting catalogue for both runs: an ATS row and an aggregator copy."""
    session.add_all(
        [
            make_opportunity(
                source="greenhouse.acme",
                source_id="100",
                url=ats_url("100"),
                title="Software Engineering Intern",
                organization=EMPLOYER,
                location=LOCATION,
            ),
            make_opportunity(
                source="arbeitnow.arbeitnow",
                source_id="aggregated-controls",
                url=posting_url("controls"),
                title="Controls Engineering Intern",
                organization=EMPLOYER,
                location=LOCATION,
            ),
        ]
    )
    session.commit()


def career_page(slug, title, **fields):
    return json_ld(posting(slug, title=title, jobLocation=JOB_LOCATION, **fields))


def search_inputs():
    """Candidates covering every outcome the report distinguishes."""
    career_source = pilot(
        "",
        {
            "robotics": career_page("robotics", "Robotics Engineering Intern"),
            "controls": career_page("controls", "Controls Engineering Intern"),
            "closed-role": career_page(
                "closed-role", "Robotics Intern", applicationStatus="closed"
            ),
            "marketing": career_page(
                "marketing", "Marketing Intern", description="Social media marketing campaigns."
            ),
            "missing": FixtureResponse(b"", 404),
        },
    )
    ats_page = json_ld(
        posting(url=ats_url("101"), title="Embedded Systems Intern", jobLocation=JOB_LOCATION)
    )
    ats_transport = FixtureTransport(
        {ATS_HOST: "93.184.216.34"},
        {
            f"https://{ATS_HOST}/robots.txt": FixtureResponse(b""),
            ats_url("101"): FixtureResponse(ats_page.encode()),
        },
    )
    urls = [
        posting_url("robotics"),  # verified, not in the catalogue: new
        posting_url("controls"),  # an aggregator row already uses this URL: review
        posting_url("closed-role"),  # official page says closed: evidence only
        posting_url("missing"),  # HTTP 404: failed observation
        posting_url("marketing"),  # verified but not STEM: rejected by C3
        ats_url("101"),  # the baseline feed already has it: duplicate
        "https://unapproved.example/jobs/intern",  # no approved policy
        posting_url("robotics"),  # same URL twice in the batch
    ]
    candidates = [SearchCandidate(url=url, source="fixture-search") for url in urls]
    return candidates, career_source, ats_transport


def inventory():
    employers = [
        Employer(
            provider="greenhouse",
            identifier="acme",
            name=EMPLOYER,
            careers_url=f"https://{ATS_HOST}/acme",
            enabled=True,
        ),
        CareerEmployer(
            provider="careers",
            identifier="acme",
            name=EMPLOYER,
            hostname=HOST,
            listing_path="/acme/openings",
            posting_prefix="/acme/jobs/",
            sector="robotics",
            countries=("DE",),
            enabled=True,
            verification={
                "official_listing_url": f"https://{HOST}/acme/openings",
                "reviewed_on": "2026-11-30",
                "reviewed_by": "fixture-reviewer",
            },
        ),
    ]
    return employers, ProviderConfig(
        greenhouse=True, lever=False, smartrecruiters=False, careers=True
    )


def run_scenario(db_factory):
    """Run the baseline and the extended dry run against the same seeded catalogue."""
    employers, providers = inventory()
    with db_factory() as session:
        seed_catalogue(session)
        runner = IngestionRunner(OpportunityStore(session), dry_run=True, track_freshness=True)
        baseline = runner.run(baseline_sources()).to_dict()
        candidates, career_source, ats_transport = search_inputs()
        extended = run_discovery(
            session,
            candidates,
            career_sources=[career_source],
            ats_transport=ats_transport,
            employers=employers[:1],
            providers=providers,
            baseline_sources=baseline_sources(),
        ).to_dict()
        assert session.query(Opportunity).count() == 2  # dry runs never write
    return baseline, extended, summarize_coverage(employers, providers)


def test_baseline_and_extended_runs_count_only_verified_new_postings(db_factory):
    baseline_report, extended_report, registry = run_scenario(db_factory)
    baseline = summarize_run(baseline_report, registry)
    extended = summarize_run(extended_report, registry)

    assert baseline["outcomes"] == {
        "fetched": 3,
        "rejected_by_scope": 1,
        "failed_validation_or_processing": 0,
        "duplicates_within_run": 0,
        "existing_catalogue_matches": 1,
        "potential_new": 1,
        "unique_valid": 2,
        "identity_and_provenance_reviews": 0,
        "official_promotions": 0,
        "closures_matched": 0,
    }
    comparison = compare_runs(baseline, extended, synthetic=True)
    difference = {key: item["difference"] for key, item in comparison["metrics"].items()}
    assert difference == {
        "fetched": 4,
        "rejected_by_scope": 1,
        "failed_validation_or_processing": 0,
        "duplicates_within_run": 1,
        "existing_catalogue_matches": 1,  # the aggregator row the official page would take over
        "potential_new": 1,  # only the verified robotics posting
        "unique_valid": 2,
        "identity_and_provenance_reviews": 0,
        "official_promotions": 1,
        "closures_matched": 0,
    }
    assert extended["discovery"] == {
        "candidates_received": 8,
        "invalid_or_unapproved": 1,
        "duplicate_candidates": 1,
        "routed_to_official_pages": 6,
        "fetch_or_verification_failed": 1,
        "fetched_and_verified": 5,
    }
    assert extended["freshness_evidence"]["official_posting_closed"] == 1
    assert extended["freshness_evidence"]["official_http_404"] == 1
    assert extended["failed_sources"] == ["careers.acme"]
    assert extended["incomplete_observations"] == {"search_verification_incomplete": 1}
    assert extended["by_source"]["careers.acme"]["countries"] == ["DE"]
    assert extended["by_source"]["greenhouse.acme"]["countries"] is None  # unknown stays unknown
    assert extended["by_source"]["careers.acme"]["page_verified"] is True
    assert extended["by_source"]["greenhouse.acme"]["provenance"] == "official"


def test_command_reproduces_the_checked_in_synthetic_snapshots(db_factory, tmp_path, capsys):
    baseline, extended, _registry = run_scenario(db_factory)
    employers, providers = inventory()
    files = {
        "baseline.json": baseline,
        "extended.json": extended,
        "employers.json": [employer.model_dump(mode="json") for employer in employers],
        "providers.json": providers.model_dump(),
    }
    for name, payload in files.items():
        (tmp_path / name).write_text(json.dumps(payload), encoding="utf-8")
    common = [
        str(tmp_path / "baseline.json"),
        str(tmp_path / "extended.json"),
        "--employers",
        str(tmp_path / "employers.json"),
        "--providers",
        str(tmp_path / "providers.json"),
        "--synthetic",
    ]

    assert main(common) == 0
    markdown = capsys.readouterr().out
    assert main([*common, "--json"]) == 0
    machine_readable = json.loads(capsys.readouterr().out)

    assert markdown.startswith("## C6 coverage comparison\n\n> **SYNTHETIC FIXTURE DATA")
    assert markdown == (SNAPSHOTS / "synthetic_comparison.md").read_text(encoding="utf-8")
    snapshot = json.loads((SNAPSHOTS / "synthetic_comparison.json").read_text(encoding="utf-8"))
    assert machine_readable == snapshot
    assert machine_readable["synthetic"] is True


def test_single_report_summary_and_unreadable_input(db_factory, tmp_path, capsys):
    baseline, _extended, registry = run_scenario(db_factory)
    text = render_summary(summarize_run(baseline, registry))
    assert text.startswith("## Ingestion coverage summary")
    assert "Search candidates" not in text  # a plain C5 report has no discovery section

    report = tmp_path / "baseline.json"
    report.write_text(json.dumps(baseline), encoding="utf-8")
    assert main([str(report), "--synthetic"]) == 0
    assert "SYNTHETIC FIXTURE DATA" in capsys.readouterr().out

    with pytest.raises(SystemExit) as error:
        main([str(tmp_path / "missing.json")])
    assert error.value.code == 2
    assert "could not read" in capsys.readouterr().err
