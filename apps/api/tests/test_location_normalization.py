"""D1: one country code, city and remote flag per posting (launch data review spellings)."""

import pytest
from sqlalchemy import select

from opportunity_api.ingestion.countries import parse_location
from opportunity_api.ingestion.locations import backfill
from opportunity_api.ingestion.persistence import NormalizedOpportunity
from opportunity_api.models import Opportunity
from tests.test_opportunities import make_opportunity


@pytest.mark.parametrize(
    ("location", "expected"),
    [
        # Same country, different spellings (launch data review, 5 Dec 2026).
        ("Amsterdam, Netherlands", ("NL", "Amsterdam", False)),
        ("Amsterdam, The Netherlands", ("NL", "Amsterdam", False)),
        ("Amsterdam, Noord-Holland, Nederland", ("NL", "Amsterdam", False)),
        ("Netherlands", ("NL", None, False)),
        ("Avignon, Provence-Alpes-Côte-d'Azur, Frankrijk", ("FR", "Avignon", False)),
        ("33100, Nordrhein-Westfalen, Deutschland", ("DE", None, False)),
        ("München, Bayern, Germany", ("DE", "Munich", False)),
        ("Munich Office", ("DE", "Munich", False)),
        ("Stuttgart Schockenriedstr. 17", ("DE", "Stuttgart", False)),
        ("Berlin Hauptstraße 5a", ("DE", "Berlin", False)),
        ("London, England, UK", ("GB", "London", False)),
        ("Belfast, Northern Ireland", ("GB", "Belfast", False)),
        ("Dublin, IE", ("IE", "Dublin", False)),
        ("Zürich", ("CH", "Zurich", False)),
        ("Zurich, CH", ("CH", "Zurich", False)),
        ("Hamburg (hybrid)", ("DE", "Hamburg", False)),
        ("The Hague - hybrid", ("NL", "The Hague", False)),
        ("Barleben, Saxony-Anhalt", ("DE", "Barleben", False)),
        # Remote.
        ("Paris, France, Remote", ("FR", "Paris", True)),
        ("Remote job, Remote", (None, None, True)),
        # Several places: one country if they agree, otherwise unknown.
        ("Bristol, UK; Cambridge, UK; London, UK", ("GB", None, False)),
        ("Barcelona; Berlin; London; Munich; Paris", (None, None, False)),
        # Unknown stays null, never guessed.
        ("Greven", (None, "Greven", False)),
        ("Europe / global", (None, None, False)),
        ("Austin, CA", (None, "Austin", False)),
        (None, (None, None, False)),
        ("", (None, None, False)),
    ],
)
def test_location_spellings_map_to_one_country(location, expected):
    assert parse_location(location) == expected


def test_ingestion_derives_the_columns_from_location():
    record = NormalizedOpportunity(
        source="arbeitnow.board",
        source_id="x",
        url="https://www.arbeitnow.com/jobs/x",
        title="Data Intern",
        location="Leiden, Zuid-Holland, Nederland, Remote",
    )
    assert (record.country, record.city, record.is_remote) == ("NL", "Leiden", True)


def test_backfill_fills_stored_rows_once(db_factory):
    with db_factory() as session:
        session.add(make_opportunity(source_id="a", location="Paris, Frankrijk"))
        session.add(make_opportunity(source_id="b", location=None))
        session.commit()
        assert backfill(session, dry_run=True) == 1
        assert backfill(session) == 1
        assert backfill(session) == 0
        stored = {row.source_id: row for row in session.scalars(select(Opportunity))}
    assert (stored["a"].country, stored["a"].city, stored["a"].is_remote) == ("FR", "Paris", False)
    assert stored["b"].country is None
