"""Source aliases on a real, migrated PostgreSQL: races, constraints and the ORM mapping.

These tests need a disposable local database with every supabase/migrations file
applied. Set C6_POSTGRES_URL (for example ``postgresql+psycopg://postgres@/c6?host=/tmp``).
They are skipped otherwise. Never point them at a hosted or shared database.
"""

import os
import threading
import time
import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.orm import Session

from opportunity_api.ingestion.persistence import NormalizedOpportunity, OpportunityStore
from opportunity_api.models import Opportunity, OpportunitySourceAlias

URL = os.environ.get("C6_POSTGRES_URL")
pytestmark = pytest.mark.skipif(not URL, reason="needs a disposable migrated PostgreSQL")


@pytest.fixture()
def engine():
    engine = create_engine(URL)
    if engine.url.host not in (None, "localhost", "127.0.0.1"):
        pytest.fail("refusing to run race tests against a non-local database")
    yield engine
    engine.dispose()


@pytest.fixture()
def names(engine):
    """Unique source names per test, removed afterwards (aliases first: RESTRICT)."""
    tag = uuid.uuid4().hex[:8]
    official, aggregator = f"greenhouse.pg{tag}", f"arbeitnow.pg{tag}"
    yield official, aggregator
    rows = "SELECT id FROM public.opportunities WHERE source IN (:official, :aggregator)"
    params = {"official": official, "aggregator": aggregator}
    with engine.begin() as connection:
        for table in ("applications", "opportunity_source_aliases"):
            connection.execute(
                text(f"DELETE FROM public.{table} WHERE opportunity_id IN ({rows})"), params
            )
        connection.execute(text(rows.replace("SELECT id FROM", "DELETE FROM")), params)
        connection.execute(
            text("DELETE FROM auth.users WHERE email LIKE :tag"), {"tag": f"%{tag}%"}
        )


def record(source, source_id, url, description):
    return NormalizedOpportunity.model_validate(
        dict(
            source=source,
            source_id=source_id,
            url=url,
            title="Software Intern",
            organization="Acme",
            location="Berlin, Germany",
            description=description,
            deadline=datetime(2027, 1, 15, tzinfo=UTC),
        )
    )


def race(first, second, *, hold=0.5):
    """Run ``first`` to its uncommitted write, start ``second`` (which must wait), then commit."""
    outcome = {}

    def run_second():
        outcome["second"] = second()

    first_store, first_call = first
    outcome["first"] = first_call()
    worker = threading.Thread(target=run_second)
    worker.start()
    time.sleep(hold)
    assert worker.is_alive(), "the second writer should be waiting on the first one's lock"
    first_store.commit()
    worker.join(10)
    assert not worker.is_alive()
    return outcome


def counts(engine, *sources):
    with Session(engine) as session:
        rows = session.scalar(
            select(func.count()).select_from(Opportunity).where(Opportunity.source.in_(sources))
        )
        ids = select(Opportunity.id).where(Opportunity.source.in_(sources))
        alias_rows = session.scalars(
            select(OpportunitySourceAlias).where(OpportunitySourceAlias.opportunity_id.in_(ids))
        ).all()
        return rows, {(alias.source, alias.source_id) for alias in alias_rows}


def test_promotion_keeps_uuid_and_application_on_the_migrated_schema(engine, names):
    official, aggregator = names
    url = f"https://boards.greenhouse.io/{official}/jobs/1"
    with Session(engine) as session:
        store = OpportunityStore(session, publish=True)
        assert store.upsert(record(aggregator, "agg-1", url, "Copy.")) == "created"
        store.commit()
        row_id = session.scalar(select(Opportunity.id).where(Opportunity.source == aggregator))
        user_id = uuid.uuid4()
        session.execute(
            text("INSERT INTO auth.users (id, email) VALUES (:id, :email)"),
            {"id": user_id, "email": f"{official}@example.invalid"},
        )
        session.execute(
            text("INSERT INTO public.applications (user_id, opportunity_id) VALUES (:u, :o)"),
            {"u": user_id, "o": row_id},
        )
        session.commit()

    with Session(engine) as session:
        store = OpportunityStore(session, publish=True)
        assert store.upsert(record(official, "1", url, "Official.")) == "promoted"
        store.commit()
        row = session.get(Opportunity, row_id)
        assert (row.source, row.source_id, row.description) == (official, "1", "Official.")
        linked = session.scalar(
            text("SELECT count(*) FROM public.applications WHERE opportunity_id = :o"),
            {"o": row_id},
        )
        assert linked == 1
    assert counts(engine, official, aggregator) == (1, {(official, "1"), (aggregator, "agg-1")})


def test_two_writers_creating_one_posting_leave_one_row(engine, names):
    official, _ = names
    posting = record(official, "7", f"https://boards.greenhouse.io/{official}/jobs/7", "Text.")
    with Session(engine) as first_session, Session(engine) as second_session:
        first, second = OpportunityStore(first_session), OpportunityStore(second_session)
        second._identities()  # its snapshot predates the first writer's commit
        outcome = race((first, lambda: first.upsert(posting)), lambda: second.upsert(posting))
        second.commit()
    assert outcome == {"first": "created", "second": "duplicate"}
    assert counts(engine, official) == (1, {(official, "7")})


def test_two_writers_promoting_one_row_agree(engine, names):
    official, aggregator = names
    url = f"https://boards.greenhouse.io/{official}/jobs/8"
    with Session(engine) as session:
        store = OpportunityStore(session)
        store.upsert(record(aggregator, "agg-8", url, "Copy."))
        store.commit()
    promotion = record(official, "8", url, "Official.")
    with Session(engine) as first_session, Session(engine) as second_session:
        first, second = OpportunityStore(first_session), OpportunityStore(second_session)
        second._identities()
        race((first, lambda: first.upsert(promotion)), lambda: second.upsert(promotion))
        second.commit()
    assert counts(engine, official, aggregator) == (1, {(official, "8"), (aggregator, "agg-8")})


def test_two_writers_recording_one_secondary_identity(engine, names):
    official, aggregator = names
    url = f"https://boards.greenhouse.io/{official}/jobs/9"
    with Session(engine) as session:
        store = OpportunityStore(session)
        store.upsert(record(official, "9", url, "Official."))
        store.commit()
    sighting = record(aggregator, "agg-9", url, "Copy.")
    with Session(engine) as first_session, Session(engine) as second_session:
        first, second = OpportunityStore(first_session), OpportunityStore(second_session)
        second._identities()
        race(
            (first, lambda: first.record_secondary_identity(sighting)),
            lambda: second.record_secondary_identity(sighting),
        )
        second.commit()
    assert counts(engine, official, aggregator) == (1, {(official, "9"), (aggregator, "agg-9")})
