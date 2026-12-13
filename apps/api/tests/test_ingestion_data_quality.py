"""Regression checks for the bugs found in the launch data review (Dec 2026).

1. Arbeitnow's feed only shows part of its live postings. Postings missing from
   it were being counted as gone and hidden, although most were still open.
2. Arbeitnow republishes postings of companies whose own job boards we read, so
   students saw the same internship twice (once per source).
3. The Cursor job board was removed; its source is now disabled.
4. Spotify's public Lever listing has returned no postings since 10 Dec 2026, which
   turned every daily ingestion run red (source_zero); its source is now disabled.
"""

from datetime import UTC, datetime, timedelta

import pytest

from opportunity_api.ingestion import official_coverage
from opportunity_api.ingestion.freshness import FreshnessTracker
from opportunity_api.ingestion.official_coverage import (
    company_key,
    covered_by_official_source,
    official_companies,
)
from opportunity_api.ingestion.persistence import OpportunityStore
from opportunity_api.ingestion.prefetch import Prefetched
from opportunity_api.ingestion.report import IngestionReport
from opportunity_api.ingestion.runner import IngestionRunner
from opportunity_api.ingestion.sources.ats import ArbeitnowAdapter, GreenhouseAdapter
from opportunity_api.models import Opportunity
from tests.test_ingestion_runner import StaticAdapter, make_raw
from tests.test_opportunities import make_opportunity

NOW = datetime(2026, 12, 5, 12, tzinfo=UTC)
ARBEITNOW = "arbeitnow.board"


def seed(db_factory, **fields):
    fields = {
        "source": ARBEITNOW,
        "source_id": "open-internship",
        "title": "Software Engineering Intern",
        "organization": "Small Startup GmbH",
        "location": "Berlin, Germany",
        **fields,
    }
    row = make_opportunity(**fields)
    with db_factory() as session:
        session.add(row)
        session.commit()
    return row


def assess(session, *, complete_listing, now=NOW, fetched=100):
    report = IngestionReport()
    source = report.source(ARBEITNOW)
    source.fetched = fetched
    FreshnessTracker(session, clock=lambda: now).assess(
        ARBEITNOW, [], source, report, european_source=True, complete_listing=complete_listing
    )
    return report


# --- 1. A partial feed cannot prove that a posting closed ----------------------


def test_a_posting_missing_from_a_partial_feed_stays_visible(db_factory):
    row = seed(db_factory)
    with db_factory() as session:
        for day in range(5):
            report = assess(session, complete_listing=False, now=NOW + timedelta(days=day))
        stored = session.get(Opportunity, row.id)
        assert stored.is_active is True
        assert stored.missing_runs == 0
        assert stored.inactive_reason is None
        assert report.totals().missing == 0
        assert "partial_listing" in {issue.code for issue in report.issues}


def test_a_complete_feed_still_hides_a_posting_after_three_missing_days(db_factory):
    # The rule for official job boards is unchanged.
    row = seed(db_factory, source=ARBEITNOW)
    with db_factory() as session:
        for day in range(3):
            assess(session, complete_listing=True, now=NOW + timedelta(days=day))
        stored = session.get(Opportunity, row.id)
        assert stored.is_active is False
        assert stored.inactive_reason == "source_missing"


def test_a_partial_feed_still_hides_postings_past_their_deadline(db_factory):
    row = seed(db_factory, deadline=NOW - timedelta(days=1))
    with db_factory() as session:
        assess(session, complete_listing=False)
        stored = session.get(Opportunity, row.id)
        assert stored.is_active is False
        assert stored.inactive_reason == "deadline_expired"


def test_only_arbeitnow_is_marked_as_a_partial_feed():
    assert ArbeitnowAdapter.complete_listing is False
    assert GreenhouseAdapter.complete_listing is True
    # Prefetching downloads sources in parallel; the flag must survive the copy.
    copied = Prefetched(StaticAdapter(ARBEITNOW, []), [], None)
    assert copied.complete_listing is True
    partial = StaticAdapter(ARBEITNOW, [])
    partial.complete_listing = False
    assert Prefetched(partial, [], None).complete_listing is False


def test_the_runner_passes_the_partial_flag_to_freshness(db_factory):
    row = seed(db_factory)
    other = make_raw(ARBEITNOW, 1, organization="Another Startup")
    partial = StaticAdapter(ARBEITNOW, [other])
    partial.complete_listing = False
    with db_factory() as session:
        IngestionRunner(OpportunityStore(session), track_freshness=True).run([partial])
        assert session.get(Opportunity, row.id).missing_runs == 0


# --- 2. The company's own job board wins over the Arbeitnow copy ---------------


@pytest.fixture
def official(monkeypatch):
    """Pretend we read HelloFresh and Databricks directly, whatever the registry says."""
    keys = frozenset({"hellofresh", "databricks"})
    monkeypatch.setattr(official_coverage, "official_companies", lambda: keys)
    return keys


@pytest.mark.parametrize(
    ("source", "organization", "expected"),
    [
        (ARBEITNOW, "hellofresh", True),
        (ARBEITNOW, "HelloFresh", True),
        (ARBEITNOW, "Hello Fresh", True),
        (ARBEITNOW, "Small Startup GmbH", False),
        (ARBEITNOW, None, False),
        # The official copy itself is never "covered".
        ("greenhouse.hellofresh", "HelloFresh", False),
    ],
)
def test_which_postings_count_as_covered(official, source, organization, expected):
    assert covered_by_official_source(source, organization) is expected


def test_the_runner_skips_arbeitnow_copies_of_official_companies(official, db_factory):
    copy = make_raw(ARBEITNOW, 1, organization="databricks")
    own = make_raw(ARBEITNOW, 2, organization="Small Startup GmbH")
    with db_factory() as session:
        report = IngestionRunner(OpportunityStore(session)).run(
            [StaticAdapter(ARBEITNOW, [copy, own])]
        )
        saved = [row.organization for row in session.query(Opportunity).all()]

    assert saved == ["Small Startup GmbH"]
    assert report.source(ARBEITNOW).rejected == 1
    assert [issue.code for issue in report.issues if issue.outcome == "rejected"] == [
        "covered_by_official_source"
    ]


def test_a_copy_already_in_the_catalogue_is_hidden_without_a_reason(official, db_factory):
    # Copies saved before this fix may no longer be in the feed, so freshness hides them.
    row = seed(db_factory, organization="HelloFresh")
    with db_factory() as session:
        assess(session, complete_listing=False)
        stored = session.get(Opportunity, row.id)
        assert stored.is_active is False
        assert stored.inactive_reason is None  # like a scope withdrawal


def test_the_real_registry_lists_the_companies_seen_twice_in_the_launch_review():
    companies = official_companies()
    assert {"databricks", "hellofresh", "doctolib"} <= companies
    # 3. Cursor's job board is gone (HTTP 404 since 30 Nov 2026), so it is disabled.
    assert "cursor" not in companies
    # 4. Spotify's Lever API lists nothing since 10 Dec 2026 (its postings are only
    # reachable by direct link), so the board is disabled like Cursor's.
    assert "spotify" not in companies
    # A legal form at the end does not stop the match (8 Dec 2026: Arbeitnow's
    # "Pennylane SAS" stayed live next to the official Pennylane board).
    assert company_key("Hello Fresh SE") == "hellofresh"


@pytest.mark.parametrize(
    ("name", "key"),
    [
        ("Pennylane SAS", "pennylane"),
        ("Sereact GmbH", "sereact"),
        ("Acme GmbH & Co. KG", "acme"),
        ("AG", "ag"),  # a name that is only a legal form is kept
        ("Johnson & Johnson", "johnsonjohnson"),  # "&" inside a name is not a legal form
    ],
)
def test_a_trailing_legal_form_is_ignored(name, key):
    assert company_key(name) == key


def test_the_live_pennylane_copy_is_now_recognised():
    assert covered_by_official_source("arbeitnow.board", "Pennylane SAS")
