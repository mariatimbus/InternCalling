"""Live postings the 9 Dec 2026 ingestion still showed wrong (243 active).

Two causes:
- Arbeitnow sends only its newest postings. "ofinto ag", "sportglobe gmbh" and
  MESH AG in Birr had left the feed but were still live, so the company-name and
  arbeitnow.ch rules added on 8 Dec never reached them. The backfill command now
  also cleans the company name of stored rows.
- Two place labels the parser did not read: "Munich HQ" (5 QuantumDiamonds
  postings) and a location written in Dutch ("Berlijn, Berlijn, Duitsland").

The international site (arbeitnow.com) says nothing about the country, so a town it
lists gets one only when the town itself is known (15 Dec: "Oberhaching" is, see
test_known_towns.py); an unknown town keeps no country.
"""

import pytest
from sqlalchemy import select

from opportunity_api.ingestion.countries import parse_location
from opportunity_api.ingestion.locations import backfill
from opportunity_api.models import Opportunity
from tests.test_opportunities import make_opportunity

ARBEITNOW_CH = "https://www.arbeitnow.ch/jobs/companies/sportglobe-gmbh/praktikum"
ARBEITNOW_COM = "https://www.arbeitnow.com/jobs/companies/volcura-gmbh/werkstudent"


@pytest.mark.parametrize(
    ("location", "expected"),
    [
        # Live cases.
        ("Munich HQ", ("DE", "Munich", False)),
        ("Berlijn, Berlijn, Duitsland", ("DE", "Berlin", False)),
        # Same labels, other spellings.
        ("London HQ", ("GB", "London", False)),
        ("Paris Headquarters", ("FR", "Paris", False)),
        ("Parijs, Frankrijk", ("FR", "Paris", False)),
        ("Zürich, Zwitserland", ("CH", "Zurich", False)),
        ("Wenen, Oostenrijk", ("AT", "Vienna", False)),
        # Nothing to read stays unknown.
        ("HQ", (None, None, False)),
        ("Greven HQ", (None, "Greven", False)),
    ],
)
def test_location_labels(location, expected):
    assert parse_location(location) == expected


def test_an_unknown_town_on_the_international_site_gets_no_country():
    assert parse_location("Greven", ARBEITNOW_COM) == (None, "Greven", False)


def stored(session):
    return {
        row.source_id: (row.organization, row.country, row.city)
        for row in session.scalars(select(Opportunity))
    }


def test_backfill_cleans_the_company_name_of_rows_the_feed_dropped(db_factory):
    with db_factory() as session:
        session.add(make_opportunity(source_id="ofinto", organization="ofinto ag"))
        session.add(make_opportunity(source_id="counter", organization="Imap Gmbh 1"))
        session.add(make_opportunity(source_id="brand", organization="cureVision"))
        session.commit()

        assert backfill(session, dry_run=True) == 2
        assert stored(session)["ofinto"] == ("ofinto ag", None, None)  # dry run writes nothing

        assert backfill(session) == 2
        names = {key: value[0] for key, value in stored(session).items()}
        assert names == {"ofinto": "ofinto AG", "counter": "Imap GmbH", "brand": "cureVision"}
        assert backfill(session) == 0


def test_name_and_place_of_one_row_count_once(db_factory):
    # The live sportglobe row: lower-case legal form and a Swiss town with no country.
    with db_factory() as session:
        session.add(
            make_opportunity(
                source_id="sportglobe",
                organization="sportglobe gmbh",
                location="Speicher",
                url=ARBEITNOW_CH,
            )
        )
        session.commit()
        assert backfill(session) == 1
        assert stored(session)["sportglobe"] == ("sportglobe GmbH", "CH", "Speicher")


def test_a_missing_company_name_is_left_alone(db_factory):
    with db_factory() as session:
        session.add(make_opportunity(source_id="none", organization=None))
        session.commit()
        assert backfill(session) == 0
