"""Exercise career registrations without opening a network connection."""

import json

import pytest
from sqlalchemy import select

from opportunity_api.ingestion import cli
from opportunity_api.ingestion.config import load_providers
from opportunity_api.ingestion.discovery import SearchCandidate, run_discovery
from opportunity_api.ingestion.persistence import OpportunityStore
from opportunity_api.ingestion.prefetch import prefetch
from opportunity_api.ingestion.registry import build_registry
from opportunity_api.ingestion.runner import IngestionRunner
from opportunity_api.ingestion.sources.careers import CareerPageAdapter
from opportunity_api.ingestion.sources.employers import CareerEmployer, load_employers
from opportunity_api.ingestion.sources.url_verification import FixtureResponse, FixtureTransport
from opportunity_api.models import Opportunity
from tests.ingestion_helpers import FixtureClient, configuration, local_database
from tests.test_career_sources import (
    EMPLOYER,
    HOST,
    LISTING_PATH,
    ORIGIN,
    POSTING_PREFIX,
    SOURCE,
    json_ld,
    listing,
    posting,
    posting_url,
)

ATS_FIXTURES = ["greenhouse.fixture", "lever.fixture", "smartrecruiters.fixture"]


@pytest.fixture(autouse=True)
def block_network(monkeypatch):
    def forbidden(*_args, **_kwargs):
        pytest.fail("registry tests must run without network access")

    monkeypatch.setattr("socket.getaddrinfo", forbidden)
    monkeypatch.setattr("socket.create_connection", forbidden)
    monkeypatch.setattr("urllib.request.OpenerDirector.open", forbidden)


def career_entry(**updates):
    return {
        "provider": "careers",
        "identifier": "acme",
        "name": EMPLOYER,
        "hostname": HOST,
        "listing_path": LISTING_PATH,
        "posting_prefix": POSTING_PREFIX,
        "enabled": True,
        "sector": "robotics",
        "countries": ["DE", "FR"],
        "verification": {
            "official_listing_url": ORIGIN + LISTING_PATH,
            "reviewed_on": "2026-11-30",
            "reviewed_by": "fixture-reviewer",
        },
    } | updates


def pilot_config(tmp_path, *, careers=True, entry=None):
    providers, employers = configuration(tmp_path)
    switches = json.loads(providers.read_text())
    switches["careers"] = careers
    providers.write_text(json.dumps(switches))
    employer_rows = json.loads(employers.read_text())
    employer_rows.append(career_entry() if entry is None else entry)
    employers.write_text(json.dumps(employer_rows))
    return providers, employers


def pilot_transport():
    detail = json_ld(posting(jobLocation={"address": {"addressCountry": "Germany"}}))
    return FixtureTransport(
        destinations={HOST: "93.184.216.34"},
        responses={
            f"{ORIGIN}/robots.txt": FixtureResponse(b"User-agent: *\nDisallow:"),
            ORIGIN + LISTING_PATH: FixtureResponse(listing("robotics").encode()),
            posting_url("robotics"): FixtureResponse(detail.encode()),
        },
    )


def test_loads_official_career_configuration_alongside_ats(tmp_path):
    providers, employers = pilot_config(tmp_path)

    assert load_providers(providers).careers is True
    configured = load_employers(employers)
    (career,) = [employer for employer in configured if isinstance(employer, CareerEmployer)]
    assert career.source_name == SOURCE
    assert career.name == EMPLOYER
    assert career.enabled is True
    assert career.sector == "robotics"
    assert set(career.countries) == {"DE", "FR"}
    assert career.model_dump(mode="json")["verification"] == career_entry()["verification"]
    assert {employer.source_name for employer in configured} == {SOURCE, *ATS_FIXTURES}


def test_unknown_coverage_and_disabled_by_default_are_supported(tmp_path):
    entry = career_entry()
    for field in ("sector", "countries", "enabled"):
        entry.pop(field)
    _, employers = pilot_config(tmp_path, entry=entry)

    (career,) = [
        employer for employer in load_employers(employers) if employer.provider == "careers"
    ]
    assert career.sector is None
    assert not career.countries
    assert career.enabled is False


@pytest.mark.parametrize(
    "updates",
    [
        {"identifier": ""},
        {"identifier": "ACME"},
        {"identifier": "acme.labs"},
        {"identifier": "acme/labs"},
        {"hostname": "*.example"},
        {"hostname": "127.0.0.1"},
        {"hostname": "careers.example:8443"},
        {"hostname": "careers.example@another.example"},
        {"listing_path": "acme/openings"},
        {"listing_path": "/acme/../openings"},
        {"listing_path": "//another.example"},
        {"posting_prefix": "/"},
        {"posting_prefix": "/acme/jobs"},
        {"posting_prefix": "/acme/%2e%2e/jobs/"},
        {"posting_prefix": "/acme/jobs/?filter=all"},
        {"enabled": "true"},
        {"countries": ["de"]},
        {"countries": ["DE", "DE"]},
    ],
)
def test_invalid_career_config_is_rejected(tmp_path, updates):
    _, employers = pilot_config(tmp_path, entry=career_entry(**updates))

    with pytest.raises(ValueError):
        load_employers(employers)


@pytest.mark.parametrize(
    "official_listing_url",
    [
        f"http://{HOST}{LISTING_PATH}",
        f"https://{HOST}.another.example{LISTING_PATH}",
        ORIGIN + "/another/openings",
    ],
)
def test_evidence_must_cover_the_exact_approved_listing(tmp_path, official_listing_url):
    entry = career_entry()
    entry["verification"]["official_listing_url"] = official_listing_url
    _, employers = pilot_config(tmp_path, entry=entry)

    with pytest.raises(ValueError):
        load_employers(employers)


def test_unreviewed_proposal_cannot_enter_configured_registry(tmp_path):
    entry = career_entry(enabled=False)
    entry.pop("verification")
    providers, employers = pilot_config(tmp_path, entry=entry)

    with pytest.raises(ValueError):
        build_registry(providers=providers, employers=employers)


@pytest.mark.parametrize("hostname", ["jobs.lever.co", "www.arbeitnow.com"])
def test_provider_hosts_cannot_be_reclassified_as_direct_career_sources(tmp_path, hostname):
    entry = career_entry(hostname=hostname)
    entry["verification"]["official_listing_url"] = f"https://{hostname}{LISTING_PATH}"
    _, employers = pilot_config(tmp_path, entry=entry)

    with pytest.raises(ValueError):
        load_employers(employers)


@pytest.mark.parametrize("same_source_name", [True, False])
def test_duplicate_career_source_or_posting_scope_is_rejected(tmp_path, same_source_name):
    _, employers = pilot_config(tmp_path)
    entries = json.loads(employers.read_text())
    if same_source_name:
        another = career_entry(hostname="another.example")
        another["verification"]["official_listing_url"] = f"https://another.example{LISTING_PATH}"
    else:
        another = career_entry(identifier="same-scope")
    entries.append(another)
    employers.write_text(json.dumps(entries))

    with pytest.raises(ValueError, match="duplicate"):
        load_employers(employers)


def test_duplicate_ats_identifier_is_still_case_insensitive(tmp_path):
    _, employers = pilot_config(tmp_path)
    entries = json.loads(employers.read_text())
    entries.append(entries[0] | {"identifier": "FIXTURE"})
    employers.write_text(json.dumps(entries))

    with pytest.raises(ValueError, match="duplicate"):
        load_employers(employers)


@pytest.mark.parametrize("invalid_switch", ["true", 1, None])
def test_career_provider_switch_is_a_strict_boolean(tmp_path, invalid_switch):
    providers, _ = pilot_config(tmp_path, careers=invalid_switch)

    with pytest.raises(ValueError):
        load_providers(providers)


def test_duplicate_provider_switch_cannot_silently_override_approval(tmp_path):
    providers, _ = pilot_config(tmp_path)
    configured = providers.read_text()
    providers.write_text(configured.removesuffix("}") + ', "careers": false}')

    with pytest.raises(ValueError):
        load_providers(providers)


@pytest.mark.parametrize(
    ("provider_enabled", "employer_enabled"),
    [(False, True), (True, False), (False, False)],
)
def test_career_selection_requires_both_switches(tmp_path, provider_enabled, employer_enabled):
    providers, employers = pilot_config(
        tmp_path, careers=provider_enabled, entry=career_entry(enabled=employer_enabled)
    )

    with pytest.raises((ValueError, KeyError)):
        build_registry(
            providers=providers,
            employers=employers,
            career_selection=[SOURCE],
            career_transport=pilot_transport(),
        )


@pytest.mark.parametrize("transport", [None, FixtureClient()])
def test_career_selection_requires_fixture_transport(tmp_path, transport):
    providers, employers = pilot_config(tmp_path)

    with pytest.raises((TypeError, ValueError)):
        build_registry(
            providers=providers,
            employers=employers,
            career_selection=[SOURCE],
            career_transport=transport,
        )


@pytest.mark.parametrize("selection", ["careers.unregistered", "greenhouse.fixture"])
def test_career_selection_does_not_fall_back_to_live_sources(tmp_path, selection):
    providers, employers = pilot_config(tmp_path)

    with pytest.raises((ValueError, KeyError)):
        build_registry(
            providers=providers,
            employers=employers,
            career_selection=[selection],
            career_transport=pilot_transport(),
        )


def test_career_fixture_transport_does_not_replace_explicit_selection(tmp_path):
    providers, employers = pilot_config(tmp_path)

    with pytest.raises(ValueError):
        build_registry(providers=providers, employers=employers, career_transport=pilot_transport())


def test_explicit_registry_runs_career_fixtures_through_dry_run(tmp_path, db_factory):
    providers, employers = pilot_config(tmp_path)
    transport = pilot_transport()
    registry = build_registry(
        providers=providers,
        employers=employers,
        career_selection=[SOURCE],
        career_transport=transport,
    )

    assert registry.names() == [SOURCE]
    assert isinstance(registry.get(SOURCE), CareerPageAdapter)
    with db_factory() as session:
        report = IngestionRunner(OpportunityStore(session), dry_run=True, track_freshness=True).run(
            prefetch(registry.resolve())
        )
        assert not report.failed_sources
        assert report.source(SOURCE).would_create == 1
        assert report.source(SOURCE).freshness_skipped == 1
        assert session.scalar(select(Opportunity)) is None


def test_registered_career_source_can_verify_search_candidates(tmp_path, db_factory):
    providers, employers = pilot_config(tmp_path)
    registry = build_registry(
        providers=providers,
        employers=employers,
        career_selection=[SOURCE],
        career_transport=pilot_transport(),
    )

    with db_factory() as session:
        result = run_discovery(
            session,
            [
                SearchCandidate(url=posting_url("robotics")),
                SearchCandidate(url=ORIGIN + LISTING_PATH),
            ],
            career_sources=registry.resolve(),
        )
        assert result.ingestion.source(SOURCE).would_create == 1
        assert [(issue.row, issue.code) for issue in result.issues] == [(2, "unapproved_url")]
        assert session.scalar(select(Opportunity)) is None


def test_default_registry_keeps_all_previous_effective_ats_sources():
    providers = load_providers()
    assert providers.careers is False
    expected = sorted(
        employer.source_name
        for employer in load_employers()
        if employer.provider != "careers"
        and employer.enabled
        and providers.enabled(employer.provider)
    )
    assert expected
    assert build_registry().names() == expected


@pytest.mark.parametrize(
    "flags",
    [
        ["--apply", "--allow-hosted", "--publish", "--freshness", "--allow-partial"],
        ["--dry-run", "--freshness", "--fail-on-anomaly"],
    ],
)
def test_c8_execution_builds_only_ats_even_with_careers_configured(
    tmp_path, monkeypatch, capsys, flags
):
    providers, employers = pilot_config(tmp_path)
    engine, url = local_database(tmp_path)
    client = FixtureClient()
    monkeypatch.setenv("DATABASE_URL", url)
    monkeypatch.setattr(
        cli, "build_registry", lambda **params: build_registry(**params, client=client)
    )

    def forbidden(*_args, **_kwargs):
        pytest.fail("the scheduled ingestion path cannot instantiate a career adapter")

    monkeypatch.setattr(CareerPageAdapter, "__init__", forbidden)
    try:
        assert cli.main([*flags, "--providers", str(providers), "--employers", str(employers)]) == 0
        report = json.loads(capsys.readouterr().out)
        assert sorted(report["sources"]) == ATS_FIXTURES
        assert report["dry_run"] == ("--dry-run" in flags)
        assert client.calls
    finally:
        engine.dispose()
