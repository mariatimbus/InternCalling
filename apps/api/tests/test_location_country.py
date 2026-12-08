"""Live postings that had no country or city (8 Dec 2026, 13 of 196 without a country).

Fixed here: a country written first ("France, Paris"), a postal code before the
city, a German state in English ("Kassel, Hesse"), "UK Based ..." read as a city,
and Arbeitnow postings that give only a town but come from a country's own
Arbeitnow site (arbeitnow.ch, arbeitnow.co.uk, ...).
"""

import pytest
from sqlalchemy import select

from opportunity_api.ingestion.countries import board_country, parse_location
from opportunity_api.ingestion.locations import backfill
from opportunity_api.ingestion.persistence import NormalizedOpportunity
from opportunity_api.models import Opportunity
from tests.test_opportunities import make_opportunity


@pytest.mark.parametrize(
    ("location", "expected"),
    [
        # Live cases.
        ("France, Paris", ("FR", "Paris", False)),  # country first, city second
        ("Kassel, Hesse", ("DE", "Kassel", False)),  # German state in English
        ("Bremen", ("DE", "Bremen", False)),  # a city that is also a German state
        ("UK Based with Global Travel", ("GB", None, False)),  # not a city
        # Same patterns, other spellings.
        ("80331, München, Deutschland", ("DE", "Munich", False)),  # postal code first
        ("Mainz, Rheinland-Pfalz", ("DE", "Mainz", False)),
        ("Based in Germany", ("DE", None, False)),
        ("Europe, Paris", ("FR", "Paris", False)),  # "Europe" is not a city
        # Unchanged: nothing to read stays unknown.
        ("33100, Nordrhein-Westfalen, Deutschland", ("DE", None, False)),
        ("Netherlands, Remote", ("NL", None, True)),
        ("Greven", (None, "Greven", False)),
        # A comma list of places in several countries has no single city.
        ("Canada, San Francisco, London, United Kingdom, Remote", (None, None, True)),
    ],
)
def test_location_text(location, expected):
    assert parse_location(location) == expected


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("https://www.arbeitnow.ch/jobs/companies/mesh-ag/internship", "CH"),
        ("https://www.arbeitnow.co.uk/jobs/companies/x/student", "GB"),
        ("https://www.arbeitnow.fr/jobs/companies/x/stage", "FR"),
        ("https://www.arbeitnow.nl/jobs/companies/x/stage", "NL"),
        # arbeitnow.com is the international site: no country.
        ("https://www.arbeitnow.com/jobs/companies/x/werkstudent", None),
        ("https://boards.greenhouse.io/acme/jobs/1", None),
        ("https://arbeitnow.ch.example.com/jobs/1", None),
        (None, None),
    ],
)
def test_country_of_an_arbeitnow_site(url, expected):
    assert board_country(url) == expected


def record(location, url):
    return NormalizedOpportunity(
        source="arbeitnow.board",
        source_id="x",
        url=url,
        title="Robotics Intern",
        location=location,
    )


def test_a_town_on_a_country_site_gets_that_country():
    row = record("Birr", "https://www.arbeitnow.ch/jobs/companies/mesh-ag/internship")
    assert (row.country, row.city, row.is_remote) == ("CH", "Birr", False)


@pytest.mark.parametrize(
    "location",
    [
        "Remote job, Remote",  # remote: the site says nothing about where the work is
        "Barcelona; Berlin",  # several places
        None,
    ],
)
def test_the_site_does_not_decide_when_the_place_is_open(location):
    row = record(location, "https://www.arbeitnow.ch/jobs/companies/x/internship")
    assert row.country is None


def test_the_location_text_wins_over_the_site():
    row = record("Paris, France", "https://www.arbeitnow.ch/jobs/companies/x/stage")
    assert row.country == "FR"


def test_backfill_uses_the_site_for_rows_already_saved(db_factory):
    url = "https://www.arbeitnow.ch/jobs/companies/sportglobe-gmbh/praktikum"
    with db_factory() as session:
        session.add(make_opportunity(source_id="a", location="Speicher", url=url))
        session.commit()
        assert backfill(session) == 1
        assert backfill(session) == 0
        row = session.scalars(select(Opportunity)).one()
    assert (row.country, row.city) == ("CH", "Speicher")
