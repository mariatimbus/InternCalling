"""Company legal forms are written correctly; the brand itself is never changed.

Live cases (Dec 2026, all from Arbeitnow): "Promos Consult Gmbh", "ofinto ag",
"sportglobe gmbh", and earlier "Imap Gmbh 1" with a counter after the legal form.
"""

import pytest
from sqlalchemy import select

from opportunity_api.ingestion.normalize import clean_company, normalize
from opportunity_api.ingestion.persistence import OpportunityStore
from opportunity_api.ingestion.runner import IngestionRunner
from opportunity_api.models import Opportunity
from tests.test_ingestion_runner import StaticAdapter, make_raw


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        # The live cases: only the legal form changes.
        ("Promos Consult Gmbh", "Promos Consult GmbH"),
        ("ofinto ag", "ofinto AG"),
        ("sportglobe gmbh", "sportglobe GmbH"),
        ("Imap Gmbh 1", "Imap GmbH"),  # Arbeitnow's counter is dropped
        ("Acme se", "Acme SE"),
        ("Müller gmbh & co. kg", "Müller GmbH & Co. KG"),  # a legal form of several words
        ("  ofinto   ag ", "ofinto AG"),  # whitespace is cleaned as before
    ],
)
def test_legal_form_is_written_officially(raw, expected):
    assert clean_company(raw) == expected


@pytest.mark.parametrize(
    "name",
    [
        "cureVision GmbH",  # lower-case brands are real spellings
        "getolo GmbH",
        "nu estate GmbH",
        "ICEYE",  # capitals may be the brand too
        "MESH AG",
        "1KOMMA5˚",
        "Novar Nederland BV",  # already correct
        "Pennylane SAS",
        "Startplatz Köln GmbH",
        "Smith & Co",  # "& Co" alone is not a legal form to fix
        "Team 1",  # a number is only a counter right after a legal form
        "Volkswagen AG 2025",  # a long number is not Arbeitnow's counter
        "AG",  # a name that is only a legal form stays as it is
    ],
)
def test_everything_else_is_left_alone(name):
    assert clean_company(name) == name


@pytest.mark.parametrize("empty", [None, "", "   "])
def test_missing_name_stays_missing(empty):
    assert clean_company(empty) is None


def test_normalize_cleans_the_organization():
    raw = make_raw("arbeitnow.de", 1, organization="sportglobe gmbh")
    assert normalize(raw)["organization"] == "sportglobe GmbH"


def test_next_run_repairs_a_name_already_saved(db_factory):
    # Rows saved before this fix keep the bad spelling until their source sends them
    # again; the next run then updates the name on the same row (same id).
    raw = make_raw("arbeitnow.de", 1, organization="ofinto ag")
    with db_factory() as session:
        IngestionRunner(OpportunityStore(session)).run([StaticAdapter("arbeitnow.de", [raw])])
        row = session.scalars(select(Opportunity)).one()
        row.organization = "ofinto ag"  # as stored by the old code
        session.commit()

        IngestionRunner(OpportunityStore(session)).run([StaticAdapter("arbeitnow.de", [raw])])

        rows = session.scalars(select(Opportunity)).all()
        assert [(r.id, r.organization) for r in rows] == [(row.id, "ofinto AG")]
