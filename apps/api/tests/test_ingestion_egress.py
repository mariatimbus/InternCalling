"""Ingestion reads as little as possible from the hosted database.

Every byte read from Supabase counts as egress. In Nov/Dec 2026 the scheduled
ingestion read every posting with its full description (about 95% of a row's
size) twice per run, every 10 minutes, and the project went over its free quota.
These tests keep descriptions out of the reads unless a run really needs them.
"""

import re

import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from opportunity_api.core.database import Base
from opportunity_api.ingestion.freshness import FreshnessTracker
from opportunity_api.ingestion.persistence import OpportunityStore
from opportunity_api.ingestion.report import IngestionReport
from opportunity_api.ingestion.runner import IngestionRunner
from opportunity_api.models import Opportunity
from tests.test_ingestion_runner import StaticAdapter, make_raw

SOURCE = "greenhouse.fixture"


@pytest.fixture
def engine():
    """A fresh in-memory database with every table."""
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    yield engine
    engine.dispose()


def reads_during(engine, action):
    """Run ``action`` and return every SELECT statement it sent to the database."""
    statements = []

    def listener(*args):
        statements.append(args[2])

    event.listen(engine, "before_cursor_execute", listener)
    try:
        result = action()
    finally:
        event.remove(engine, "before_cursor_execute", listener)
    return result, [s for s in statements if s.lstrip().upper().startswith("SELECT")]


def run(engine, records, **runner_options):
    # Same session settings as the CLI: rows stay loaded across per-source commits.
    with Session(engine, autoflush=False, expire_on_commit=False) as session:
        store = OpportunityStore(session, publish=True)
        return IngestionRunner(store, **runner_options).run([StaticAdapter(SOURCE, records)])


def hide(engine, source_id, reason="source_missing"):
    with Session(engine) as session:
        row = session.scalar(select(Opportunity).where(Opportunity.source_id == source_id))
        row.is_active, row.inactive_reason = False, reason
        session.commit()


def test_a_run_never_reads_descriptions_of_hidden_postings(engine):
    records = [make_raw(SOURCE, number, deadline_raw=None) for number in range(4)]
    run(engine, records)
    hide(engine, records[3].source_id)

    # The hidden posting is no longer in the feed; the live ones are unchanged.
    _, reads = reads_during(engine, lambda: run(engine, records[:3], track_freshness=True))

    description_reads = [s for s in reads if "opportunities.description" in s]
    assert description_reads, "live postings still need their descriptions"
    # Every read that carries descriptions filters on live postings (``WHERE ...
    # is_active``), not just lists the column.
    assert all(re.search(r"WHERE.*is_active", s, re.S | re.I) for s in description_reads)


def test_a_hidden_posting_that_returns_is_still_compared_correctly(engine):
    record = make_raw(SOURCE, 1, deadline_raw=None)
    run(engine, [record])
    hide(engine, record.source_id)

    changed = record.model_copy(update={"description": "New text for the same internship."})
    report = run(engine, [changed])

    assert report.totals().updated == 1
    with Session(engine) as check:
        stored = check.scalar(select(Opportunity).where(Opportunity.source_id == record.source_id))
        # Its description was loaded on demand and the new text was saved.
        assert stored.description == "New text for the same internship."


def test_a_preview_reads_no_descriptions_at_all(engine):
    records = [make_raw(SOURCE, number, deadline_raw=None) for number in range(3)]
    run(engine, records)

    _, reads = reads_during(engine, lambda: run(engine, records, dry_run=True))

    assert reads
    assert not any("opportunities.description" in s for s in reads)


def test_freshness_still_checks_live_postings_against_the_scope_rules(engine):
    # The scope re-check reads the description of live rows that the feed no
    # longer lists, so deferring it must not skip that check.
    senior = make_raw(SOURCE, 1, deadline_raw=None)
    run(engine, [senior])
    with Session(engine) as edit:
        row = edit.scalar(select(Opportunity).where(Opportunity.source_id == senior.source_id))
        row.title = "Werkstudent (m/w/d) Customer Service"
        edit.commit()

    report = run(engine, [make_raw(SOURCE, 2, deadline_raw=None)], track_freshness=True)

    assert report.source(SOURCE).inactivated == 1


def test_freshness_on_its_own_reads_live_descriptions_in_one_query(engine):
    # Found in review: when nothing else had loaded the catalogue first (a dry run,
    # or a source with no accepted postings), freshness read each live description
    # with its own query.
    run(engine, [make_raw(SOURCE, number, deadline_raw=None) for number in range(4)])

    def assess():
        with Session(engine) as session:
            report = IngestionReport()
            source = report.source(SOURCE)
            source.fetched = 10
            FreshnessTracker(session).assess(SOURCE, [], source, report)

    _, reads = reads_during(engine, assess)

    per_row = [s for s in reads if "opportunities.description" in s and "opportunities.id =" in s]
    assert per_row == []
    assert len([s for s in reads if "opportunities.description" in s]) == 1


def test_loading_descriptions_keeps_an_unsaved_edit(engine):
    # Found in review: loading descriptions replaced an edit that was made in the
    # same session but not saved yet.
    record = make_raw(SOURCE, 1, deadline_raw=None)
    run(engine, [record])

    with Session(engine, autoflush=False) as session:
        row = session.scalar(select(Opportunity).where(Opportunity.source_id == record.source_id))
        row.description = "Edited, not saved yet."
        OpportunityStore(session)._identities()  # builds the catalogue snapshot
        assert row.description == "Edited, not saved yet."
        session.commit()

    with Session(engine) as check:
        stored = check.scalar(select(Opportunity).where(Opportunity.source_id == record.source_id))
        assert stored.description == "Edited, not saved yet."
