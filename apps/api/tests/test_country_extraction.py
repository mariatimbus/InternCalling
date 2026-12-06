"""Structured addressCountry codes are expanded before C3; nothing else changes."""

import pytest
from sqlalchemy import select

from opportunity_api.ingestion.countries import ISO_COUNTRY_NAMES, country_name
from opportunity_api.ingestion.persistence import OpportunityStore
from opportunity_api.ingestion.runner import IngestionRunner
from opportunity_api.ingestion.scope import EUROPE_PATTERN, assess_scope
from opportunity_api.ingestion.sources.careers import _location
from opportunity_api.models import Opportunity
from tests.test_career_sources import SOURCE, json_ld, listing, pilot, posting

TITLE = "Robot Software Integration Intern"
DESCRIPTION = "Robotics software internship for students."


def place(country=None, locality="Schönaich", region=None):
    address = {"addressLocality": locality}
    if region is not None:
        address["addressRegion"] = region
    if country is not None:
        address["addressCountry"] = country
    return {"@type": "Place", "address": address}


@pytest.mark.parametrize(
    ("code", "name"),
    [
        ("DE", "Germany"),
        ("AT", "Austria"),
        ("CH", "Switzerland"),
        ("RO", "Romania"),
        ("FR", "France"),
        ("NL", "Netherlands"),
        ("CA", "Canada"),
        ("IN", "India"),
        ("IL", "Israel"),
    ],
)
def test_iso_codes_become_country_names_and_keep_locality_and_region(code, name):
    location = _location(place(code, region="Region"))
    assert location == f"Schönaich, Region, {name}"
    assert _location(place({"@type": "Country", "name": code})) == f"Schönaich, {name}"


def test_missing_country_is_not_invented():
    assert _location(place(region="Baden-Württemberg")) == "Schönaich, Baden-Württemberg"


@pytest.mark.parametrize("value", ["XX", "ZZ", "de", "DEU", "D1", " ", "EU", "UK"])
def test_invalid_or_non_iso_codes_are_left_as_they_are(value):
    assert country_name(value) == value


@pytest.mark.parametrize("name", ["Germany", "Deutschland", "Österreich", "United Kingdom"])
def test_country_names_are_left_as_they_are(name):
    assert _location(place(name)) == f"Schönaich, {name}"


def test_only_the_country_field_is_expanded():
    # "ON" is a region code and stays a region code; only addressCountry is converted.
    assert _location(place("CA", locality="Toronto", region="ON")) == "Toronto, ON, Canada"


def test_multiple_job_locations_are_each_expanded():
    locations = [place("DE", locality="Munich"), place("AT", locality="Vienna")]
    assert _location(locations) == "Munich, Germany; Vienna, Austria"
    # A place without any usable location still voids the whole set, as before.
    assert _location([place("DE"), {"@type": "Place"}]) is None


@pytest.mark.parametrize("code", ["DE", "AT", "CH", "RO", "FR", "NL"])
def test_c3_accepts_european_countries_unchanged(code):
    decision = assess_scope(TITLE, DESCRIPTION, _location(place(code)))
    assert decision.accepted and decision.code == "in_scope"


@pytest.mark.parametrize("code", ["CA", "IN", "US"])
def test_c3_still_rejects_countries_outside_europe(code):
    decision = assess_scope(TITLE, DESCRIPTION, _location(place(code)))
    assert not decision.accepted and decision.code == "outside_europe"


def test_c3_does_not_accept_a_country_it_does_not_know():
    # Israel is not in C3's vocabulary, so the posting waits for a person.
    decision = assess_scope(TITLE, DESCRIPTION, _location(place("IL")))
    assert not decision.accepted and decision.requires_review


def test_no_territory_outside_europe_reads_as_europe():
    european = {code for code, name in ISO_COUNTRY_NAMES.items() if EUROPE_PATTERN.search(name)}
    assert european.isdisjoint({"US", "CA", "IN", "IL", "BQ", "GF", "PF", "IO", "VG", "SX"})
    assert {"DE", "AT", "CH", "RO", "FR", "NL", "GB"} <= european


def test_a_verified_page_with_an_iso_country_passes_c3_geography(db_factory):
    address = {
        "addressLocality": "Schönaich",
        "addressRegion": "Baden-Württemberg",
        "addressCountry": "DE",
    }
    page = json_ld(posting(jobLocation={"address": address}))
    with db_factory() as session:
        report = IngestionRunner(OpportunityStore(session), dry_run=True).run(
            [pilot(listing("robotics"), {"robotics": page})]
        )
        assert report.source(SOURCE).would_create == 1
        assert not any(issue.code == "outside_europe" for issue in report.issues)
        assert session.scalar(select(Opportunity)) is None  # dry run
