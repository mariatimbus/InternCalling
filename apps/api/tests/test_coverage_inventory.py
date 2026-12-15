"""Coverage reports describe configuration, never live vacancy availability."""

import json

from opportunity_api.ingestion.config import ProviderConfig, load_providers
from opportunity_api.ingestion.coverage_inventory import main, summarize_coverage
from opportunity_api.ingestion.sources.employers import CareerEmployer, Employer, load_employers


def test_current_configuration_distinguishes_employers_and_the_aggregate_feed():
    inventory = summarize_coverage(load_employers(), load_providers())

    assert inventory["totals"] == {
        "configured_sources": 203,
        # Disabled: Cursor (board gone) and Spotify (public listing empty since 10 Dec 2026)
        "employer_switch_enabled_sources": 197,
        "scheduled_sources": 189,
        "aggregator_sources": 1,
        "configured_employers": 202,
        "employer_switch_enabled_employers": 196,
        "ats_configured_employers": 202,
        "ats_scheduled_employers": 188,
        "review_attested_official_sources": 0,
        "employers_with_observed_valid_opportunities": None,
    }
    assert inventory["providers"]["smartrecruiters"] == {
        "enabled": False,
        "configured_sources": 8,
        "employer_switch_enabled_sources": 8,
        "scheduled_sources": 0,
        "offline_pilot_eligible_sources": 0,
    }
    assert inventory["providers"]["careers"]["enabled"] is False
    sources = {row["source"]: row for row in inventory["sources"]}
    aggregator = next(row for row in sources.values() if row["provider"] == "arbeitnow")
    assert aggregator["family"] == "aggregator"
    assert not aggregator["employer_configured_on_ats"]
    assert not aggregator["employer_scheduled_on_ats"]
    assert aggregator["official_source_evidence_status"] == "not_applicable"
    ats = sources["greenhouse.stripe"]
    assert ats["sector"] is ats["countries"] is ats["observed_valid_opportunities"] is None
    assert ats["official_source_evidence_status"] == "not_recorded"
    assert ats["employer_configured_on_ats"] and ats["employer_scheduled_on_ats"]


def career_employer(identifier, name, **fields):
    hostname = f"{identifier}.example"
    return CareerEmployer.model_validate(
        {
            "provider": "careers",
            "identifier": identifier,
            "name": name,
            "hostname": hostname,
            "listing_path": "/careers",
            "posting_prefix": "/jobs/",
            "verification": {
                "official_listing_url": f"https://{hostname}/careers",
                "reviewed_on": "2026-11-30",
                "reviewed_by": "fixture-reviewer",
            },
            **fields,
        }
    )


def test_attested_coverage_remains_offline_and_distinguishes_unknown_metadata():
    career = career_employer(
        "robotics",
        "Acme Robotics",
        enabled=True,
        sector="robotics",
        countries=["DE", "FR"],
    )
    unknown = career_employer("engineering", "Example Engineering")
    ats = Employer(
        provider="lever",
        identifier="acme",
        name="ACME Robotics",
        careers_url="https://jobs.lever.co/acme",
        enabled=True,
    )
    providers = ProviderConfig(greenhouse=False, lever=True, smartrecruiters=False, careers=True)
    inventory = summarize_coverage([career, unknown, ats], providers)

    assert inventory["totals"]["configured_employers"] == 2
    assert inventory["totals"]["review_attested_official_sources"] == 2
    assert inventory["totals"]["employers_with_observed_valid_opportunities"] is None
    assert inventory["providers"]["careers"]["offline_pilot_eligible_sources"] == 1
    assert inventory["providers"]["careers"]["scheduled_sources"] == 0
    rows = {row["source"]: row for row in inventory["sources"]}
    approved = rows["careers.robotics"]
    assert approved["official_source_evidence_status"] == "review_attested"
    assert approved["official_source_evidence"]["reviewed_by"] == "fixture-reviewer"
    assert approved["countries"] == ["DE", "FR"]
    assert approved["sector"] == "robotics"
    assert approved["employer_scheduled_on_ats"]
    unresolved = rows["careers.engineering"]
    assert unresolved["countries"] is unresolved["sector"] is None
    assert not unresolved["offline_pilot_eligible"]
    assert not unresolved["employer_configured_on_ats"]


def test_default_cli_writes_json_without_network(capsys, monkeypatch):
    def blocked(*args, **kwargs):
        raise AssertionError("registry inventory must not access the network")

    monkeypatch.setattr("socket.getaddrinfo", blocked)
    monkeypatch.setattr("socket.create_connection", blocked)
    assert main([]) == 0
    inventory = json.loads(capsys.readouterr().out)
    assert len(inventory["sources"]) == 203
    assert inventory["totals"]["scheduled_sources"] == 189
