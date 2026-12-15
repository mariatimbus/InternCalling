"""Live postings without a country on 15 Dec 2026 (14 of 297 active).

- 10 name one town the parser did not know: 9 German towns on arbeitnow.com (the
  international site, which says nothing about the country) and Grenoble on
  Kickmaker's Lever board. The town names one country, so it fills the country.
- "Homeoffice, Remote" was read as a city called "Homeoffice": it is remote work.
- 3 list places in several countries or "Europe / global": no single country is
  right, so they stay without one on purpose.
"""

import pytest

from opportunity_api.ingestion.countries import parse_location

ARBEITNOW_COM = "https://www.arbeitnow.com/jobs/companies/example-gmbh/werkstudent"


@pytest.mark.parametrize(
    ("location", "expected"),
    [
        ("Ettlingen", ("DE", "Ettlingen", False)),
        ("Frankfurt am Main", ("DE", "Frankfurt am Main", False)),
        ("Glatten, Remote", ("DE", "Glatten", True)),
        ("Gutach im Breisgau", ("DE", "Gutach im Breisgau", False)),
        ("Münster", ("DE", "Münster", False)),
        ("Oberhaching", ("DE", "Oberhaching", False)),
        ("Oldenburg", ("DE", "Oldenburg", False)),
        ("Wiesbaden", ("DE", "Wiesbaden", False)),
        ("Grenoble", ("FR", "Grenoble", False)),
    ],
)
def test_live_towns_get_their_country(location, expected):
    assert parse_location(location, ARBEITNOW_COM) == expected


@pytest.mark.parametrize(
    ("location", "expected"),
    [
        ("Nürnberg", ("DE", "Nuremberg", False)),  # local spelling, one city name
        ("MÜNSTER", ("DE", "MÜNSTER", False)),  # case does not matter for the country
        ("Grenoble, France", ("FR", "Grenoble", False)),
        ("Oldenburg, Niedersachsen", ("DE", "Oldenburg", False)),
    ],
)
def test_other_spellings_of_known_towns(location, expected):
    assert parse_location(location) == expected


@pytest.mark.parametrize(
    ("location", "expected"),
    [
        ("Homeoffice, Remote", (None, None, True)),  # live case
        ("Homeoffice", (None, None, True)),
        ("Home-Office", (None, None, True)),
        ("Home Office, Berlin", ("DE", "Berlin", True)),
        # A real office label still goes; the city stays.
        ("Berlin office", ("DE", "Berlin", False)),
        ("Paris offices", ("FR", "Paris", False)),
    ],
)
def test_home_office_is_remote_work_not_a_city(location, expected):
    assert parse_location(location, ARBEITNOW_COM) == expected


@pytest.mark.parametrize(
    "location",
    [
        "Barcelona; Berlin; London; Munich; Paris",
        "Berlin / Cologne / Karlsruhe / Munich / Zurich / London",
        "Europe / global",
    ],
)
def test_places_in_several_countries_keep_no_country(location):
    assert parse_location(location)[0] is None


def test_a_known_town_never_overrides_a_country_that_is_written():
    # "Münster" is the German city, but a text that names Switzerland is in Switzerland.
    assert parse_location("Münster, Switzerland") == ("CH", "Münster", False)
