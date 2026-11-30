"""The supervised live pilot, run end to end over simulated DNS, sockets and TLS."""

import json
from datetime import datetime

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from opportunity_api.ingestion.config import load_providers
from opportunity_api.ingestion.coverage_inventory import summarize_coverage
from opportunity_api.ingestion.coverage_report import posting_country, stem_field
from opportunity_api.ingestion.discovery import SearchCandidate
from opportunity_api.ingestion.models import RawOpportunity
from opportunity_api.ingestion.pilot import (
    create_empty_catalogue,
    main,
    read_only_engine,
    run_pilot,
)
from opportunity_api.ingestion.registry import build_registry
from opportunity_api.ingestion.smoke import FixtureAdapter
from opportunity_api.ingestion.sources.employers import load_employers
from opportunity_api.models import Opportunity
from tests.test_career_live_transport import (
    POSTING,
    FakeNetwork,
    http_response,
    pilot_config,
    transport,
)

PAGE = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    "url": POSTING,
    "title": "Robotics Engineering Intern",
    "hiringOrganization": {"name": "Acme Robotics"},
    "jobLocation": {"address": {"addressLocality": "Berlin", "addressCountry": "Germany"}},
}


@pytest.fixture(autouse=True)
def block_network(monkeypatch):
    def forbidden(*_args, **_kwargs):
        pytest.fail("the pilot tests must run without network access")

    monkeypatch.setattr("socket.getaddrinfo", forbidden)
    monkeypatch.setattr("socket.create_connection", forbidden)


def baseline():
    record = RawOpportunity(
        source="greenhouse.acme",
        source_id="100",
        source_url="https://job-boards.greenhouse.io/acme/jobs/100",
        title="Software Engineering Intern",
        organization="Acme Robotics",
        location="Berlin, Germany",
        description="Python software internship.",
    )
    return [FixtureAdapter("greenhouse.acme", [record])]


def test_pilot_compares_runs_on_a_read_only_copy_and_lists_new_postings(tmp_path):
    employers, providers = pilot_config(tmp_path)
    page = f'<script type="application/ld+json">{json.dumps(PAGE)}</script>'.encode()
    network = FakeNetwork(http_response(404, b""), http_response(200, page))
    live = transport(network, max_requests=10)
    careers = build_registry(
        providers=providers,
        employers=employers,
        career_selection=["careers.acme"],
        career_transport=live,
        live_pilot=True,
    ).resolve()
    catalogue = tmp_path / "catalogue.db"
    create_empty_catalogue(catalogue)
    before = catalogue.read_bytes()
    candidates = [
        SearchCandidate(url=POSTING),
        SearchCandidate(url="https://unapproved.example/jobs/intern"),  # never fetched
    ]

    summary = run_pilot(
        catalogue=catalogue,
        candidates=candidates,
        career_sources=careers,
        baseline_sources=baseline(),
        inventory=summarize_coverage(load_employers(employers), load_providers(providers)),
        out=tmp_path / "reports",
    )

    assert catalogue.read_bytes() == before  # opened read-only, nothing written
    assert network.dialed == [("93.184.216.34", 443)] * 2  # robots.txt and the one posting
    assert summary["new_verified_postings"] == 1
    written = sorted(path.name for path in (tmp_path / "reports").iterdir())
    assert written == [
        "baseline.json",
        "comparison.json",
        "comparison.md",
        "extended.json",
        "new-postings.json",
        "new-postings.md",
        "run.json",
    ]
    comparison = json.loads((tmp_path / "reports" / "comparison.json").read_text())
    assert comparison["synthetic"] is False
    assert comparison["metrics"]["potential_new"] == {"baseline": 1, "extended": 2, "difference": 1}
    assert comparison["extended"]["discovery"]["invalid_or_unapproved"] == 1
    (posting,) = json.loads((tmp_path / "reports" / "new-postings.json").read_text())
    assert (posting["country"], posting["stem_field"], posting["provenance"]) == (
        "DE",
        "robotics_and_automation",
        "official",
    )
    assert datetime.fromisoformat(posting["verified_at"]).tzinfo is not None
    with pytest.raises(FileExistsError):  # earlier evidence is never overwritten
        run_pilot(
            catalogue=catalogue,
            candidates=[],
            career_sources=[],
            baseline_sources=[],
            inventory={},
            out=tmp_path / "reports",
        )


def test_catalogue_copy_is_read_only_and_must_already_exist(tmp_path):
    with pytest.raises(ValueError):
        read_only_engine(tmp_path / "missing.db")
    catalogue = tmp_path / "catalogue.db"
    create_empty_catalogue(catalogue)
    with pytest.raises(ValueError):
        create_empty_catalogue(catalogue)
    engine = read_only_engine(catalogue)
    with Session(engine) as session:
        assert session.scalar(select(func.count()).select_from(Opportunity)) == 0
        with pytest.raises(OperationalError):
            session.execute(text("DELETE FROM opportunities"))
    engine.dispose()


def test_command_refuses_to_start_without_live_confirmation(tmp_path, capsys):
    employers, providers = pilot_config(tmp_path)
    args = [
        "--select",
        "careers.acme",
        "--employers",
        str(employers),
        "--providers",
        str(providers),
        "--candidates",
        str(tmp_path / "c.csv"),
        "--catalogue",
        str(tmp_path / "x.db"),
        "--out",
        str(tmp_path / "out"),
    ]
    with pytest.raises(SystemExit) as error:
        main(args)
    assert error.value.code == 2
    assert "--live" in capsys.readouterr().err
    assert not (tmp_path / "out").exists()


@pytest.mark.parametrize(
    ("title", "field"),
    [
        ("Robotics Engineering Intern", "robotics_and_automation"),
        ("Machine Learning Algo Intern", "data_and_ai"),
        ("Software Testing Intern", "software_and_computing"),
        ("Physics, Optics & Photonics Internship", "physics_and_optics"),
        ("Embedded Hardware Working Student", "electrical_and_electronics"),
        ("Neurodivergent Interns Program", "unknown"),
        (None, "unknown"),
    ],
)
def test_reporting_only_stem_field(title, field):
    assert stem_field(title) == field


@pytest.mark.parametrize(
    ("location", "country"),
    [
        ("Veldhoven, Netherlands", "NL"),
        ("München, Deutschland", "DE"),
        ("Berlin, Germany; Munich, Germany", "DE"),
        ("Berlin, Germany; Paris, France", "unknown"),  # two countries: no single answer
        ("Eindhoven", "unknown"),  # a city alone is not proof of a country
        (None, "unknown"),
    ],
)
def test_reporting_only_country(location, country):
    assert posting_country(location) == country


def test_command_writes_reports_and_run_metadata(tmp_path, monkeypatch, capsys):
    employers, providers = pilot_config(tmp_path)
    page = f'<script type="application/ld+json">{json.dumps(PAGE)}</script>'.encode()
    network = FakeNetwork(http_response(404, b""), http_response(200, page))
    # The real transport class, with simulated DNS, sockets and TLS underneath.
    monkeypatch.setattr(
        "opportunity_api.ingestion.pilot.PinnedHTTPSTransport",
        lambda **limits: transport(network, **limits),
    )
    candidates = tmp_path / "candidates.csv"
    candidates.write_text(f"url,query\n{POSTING},robotics intern berlin\n", encoding="utf-8")
    out = tmp_path / "reports"
    args = [
        "--live",
        "--select",
        "careers.acme",
        "--employers",
        str(employers),
        "--providers",
        str(providers),
        "--candidates",
        str(candidates),
        "--catalogue",
        str(tmp_path / "catalogue.db"),
        "--empty-catalogue",
        "--out",
        str(out),
        # No baseline feeds in this test: the provider switches turn every ATS off.
        "--baseline-providers",
        str(providers),
        "--baseline-employers",
        str(employers),
        "--max-requests",
        "5",
    ]
    assert main(args) == 0
    run = json.loads((out / "run.json").read_text())
    assert run["live"] is True and run["live_requests_sent"] == 2
    assert run["selected_sources"] == ["careers.acme"] and run["baseline_sources"] == 0
    assert run["budget"] == {"max_requests": 5, "max_minutes": 15}
    assert run["new_verified_postings"] == 1
    assert "Reports written" in capsys.readouterr().err
