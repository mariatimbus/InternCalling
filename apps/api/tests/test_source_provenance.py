"""C6 provenance: source aliases, official promotion, official closure and reopening."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session

from opportunity_api.core.database import Base
from opportunity_api.ingestion.models import RawOpportunity
from opportunity_api.ingestion.persistence import NormalizedOpportunity, OpportunityStore
from opportunity_api.ingestion.report import IngestionError
from opportunity_api.ingestion.runner import IngestionRunner
from opportunity_api.ingestion.smoke import FixtureAdapter
from opportunity_api.ingestion.sources.careers import ClosedPosting
from opportunity_api.ingestion.sources.url_verification import FixtureResponse
from opportunity_api.models import Application, Opportunity, OpportunitySourceAlias, User
from tests.test_career_sources import (
    EMPLOYER,
    SOURCE,
    json_ld,
    listing,
    pilot,
    posting,
    posting_url,
)
from tests.test_ingestion_dedupe import AGGREGATOR_SOURCE, OFFICIAL_SOURCE, OFFICIAL_URL
from tests.test_opportunities import make_opportunity

FUTURE = datetime(2027, 1, 15, tzinfo=UTC)
CHECKED_AT = datetime(2026, 11, 30, 9, 0, tzinfo=UTC)
AGGREGATOR_URL = "https://www.arbeitnow.com/jobs/acme-software-intern"


@pytest.fixture()
def store():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as session:
        yield OpportunityStore(session, publish=True)
    engine.dispose()


def posting_record(**changes):
    values = dict(
        source=OFFICIAL_SOURCE,
        source_id="12345",
        url=OFFICIAL_URL,
        title="Software Intern",
        organization="Acme",
        location="Berlin, Germany",
        description="Official description.",
        deadline=FUTURE,
    )
    values.update(changes)
    return NormalizedOpportunity.model_validate(values)


def aggregator_record(**changes):
    values = dict(source=AGGREGATOR_SOURCE, source_id="agg-1", description="Copied description.")
    return posting_record(**{**values, **changes})


def closed(**changes):
    values = dict(
        source=OFFICIAL_SOURCE,
        source_id="12345",
        url=OFFICIAL_URL,
        title="Software Intern",
        organization="Acme",
        verified_at=CHECKED_AT,
    )
    return ClosedPosting(**{**values, **changes})


def only_row(store):
    (row,) = store.session.scalars(select(Opportunity)).all()
    return row


def aliases(store):
    return {
        (alias.source, alias.source_id): alias
        for alias in store.session.scalars(select(OpportunitySourceAlias))
    }


def add_application(store, row):
    application = Application(
        user=User(email="provenance@example.invalid", full_name="Fixture"), opportunity=row
    )
    store.session.add(application)
    store.session.commit()
    return application.id


def test_promoted_row_keeps_its_uuid_and_finds_aggregator_replays_through_the_alias(store):
    assert store.upsert(aggregator_record()) == "created"
    store.commit()
    row = only_row(store)
    original_id = row.id
    application_id = add_application(store, row)

    assert store.upsert(posting_record()) == "promoted"
    store.commit()
    assert (row.id, row.source, row.source_id, row.description) == (
        original_id,
        OFFICIAL_SOURCE,
        "12345",
        "Official description.",
    )
    assert set(aliases(store)) == {(AGGREGATOR_SOURCE, "agg-1"), (OFFICIAL_SOURCE, "12345")}

    # The aggregator later links to its own page: the alias still finds the same row.
    replay = aggregator_record(url=AGGREGATOR_URL, description="Rewritten copy.")
    assert store.upsert(replay) == "duplicate"
    store.commit()
    assert only_row(store).description == "Official description."
    assert store.session.get(Application, application_id).opportunity_id == original_id


def test_identity_aliased_to_one_row_and_url_of_another_is_a_conflict(store):
    store.upsert(aggregator_record())
    store.upsert(posting_record(source_id="99", url="https://boards.greenhouse.io/acme/jobs/99"))
    store.commit()
    before = {
        row.id: (row.source, row.source_id) for row in store.session.scalars(select(Opportunity))
    }
    # The aggregator's key belongs to the first row; this URL belongs to the second.
    with pytest.raises(IngestionError) as error:
        store.upsert(aggregator_record(url="https://boards.greenhouse.io/acme/jobs/99"))
    assert error.value.code == "identity_conflict" and error.value.review
    after = {
        row.id: (row.source, row.source_id) for row in store.session.scalars(select(Opportunity))
    }
    assert after == before


def test_failed_promotion_rolls_back_every_change(store):
    store.upsert(aggregator_record())
    other = store.upsert(
        posting_record(source_id="77", url="https://boards.greenhouse.io/acme/jobs/77")
    )
    assert other == "created"
    store.commit()
    other_row = store.session.scalar(select(Opportunity).where(Opportunity.source_id == "77"))
    # Another writer already gave the official identity to a different row.
    store.session.add(
        OpportunitySourceAlias(
            source=OFFICIAL_SOURCE, source_id="12345", opportunity_id=other_row.id
        )
    )
    store.session.flush()
    with pytest.raises(IngestionError) as error:
        store.upsert(posting_record())
    assert error.value.code == "identity_conflict"
    store.commit()
    aggregated = store.session.scalar(
        select(Opportunity).where(Opportunity.source == AGGREGATOR_SOURCE)
    )
    store.session.refresh(aggregated)
    assert (aggregated.source_id, aggregated.description) == ("agg-1", "Copied description.")


def test_verified_closure_hides_the_posting_and_keeps_its_history(store):
    store.upsert(posting_record())
    store.commit()
    row = only_row(store)
    application_id = add_application(store, row)

    assert store.close_officially(closed(), CHECKED_AT) == str(row.id)
    store.commit()
    assert (row.is_active, row.inactive_reason) == (False, "official_closed")
    assert row.description == "Official description." and row.deadline is not None
    assert aliases(store)[(OFFICIAL_SOURCE, "12345")].verified_at.replace(tzinfo=UTC) == CHECKED_AT
    assert store.session.get(Application, application_id).opportunity_id == row.id


def test_closure_keeps_an_expired_deadline_and_ignores_unproven_identities(store):
    store.upsert(posting_record())
    store.commit()
    row = only_row(store)
    row.is_active, row.inactive_reason = False, "deadline_expired"
    store.commit()
    assert store.close_officially(closed(), CHECKED_AT) == str(row.id)
    assert row.inactive_reason == "deadline_expired"  # a valid reason is never replaced

    stranger = closed(source_id="555", url="https://boards.greenhouse.io/acme-fixture/jobs/555")
    assert store.close_officially(stranger, CHECKED_AT) is None


def test_official_evidence_reopens_a_closure_but_never_past_the_deadline(store):
    store.upsert(posting_record())
    store.commit()
    row = only_row(store)
    store.close_officially(closed(), CHECKED_AT)
    store.commit()

    past = datetime.now(UTC) - timedelta(days=1)
    store.upsert(posting_record(deadline=past, description="Still listed."))
    store.commit()
    assert (row.is_active, row.inactive_reason) == (False, "official_closed")

    store.upsert(posting_record(description="Reopened."))
    store.commit()
    assert (row.is_active, row.inactive_reason) == (True, None)


def test_secondary_feed_cannot_rewrite_or_reopen_an_officially_closed_row(store):
    store.upsert(aggregator_record())
    store.commit()
    row = only_row(store)
    # Official page evidence closes the aggregator's row through the shared URL.
    assert store.close_officially(closed(), CHECKED_AT) == str(row.id)
    store.commit()

    assert store.upsert(aggregator_record(description="Copy says it is open.")) == "duplicate"
    store.commit()
    assert (row.is_active, row.inactive_reason, row.description) == (
        False,
        "official_closed",
        "Copied description.",
    )


def career_row(**changes):
    values = dict(
        title="Robotics Engineering Intern",
        organization=EMPLOYER,
        source=SOURCE,
        source_id="robotics",
        url=posting_url("robotics"),
        location="Berlin, Germany",
    )
    return make_opportunity(**{**values, **changes})


def test_page_closure_is_written_only_with_the_explicit_page_write_switch(db_factory):
    page = json_ld(posting(applicationStatus="closed"))
    with db_factory() as session:
        session.add(career_row())
        session.commit()
        store = OpportunityStore(session)
        blocked = IngestionRunner(store).run([pilot(listing("robotics"), {"robotics": page})])
        assert any(issue.code == "career_dry_run_required" for issue in blocked.issues)
        row = session.scalar(select(Opportunity))
        assert row.is_active

        written = IngestionRunner(store, allow_page_writes=True).run(
            [pilot(listing("robotics"), {"robotics": page})]
        )
        assert any(issue.code == "official_closure_recorded" for issue in written.issues)
        session.refresh(row)
        assert (row.is_active, row.inactive_reason) == (False, "official_closed")
        alias = session.get(OpportunitySourceAlias, (SOURCE, "robotics"))
        assert alias.verified_at is not None


@pytest.mark.parametrize("status", [404, 410, 403, 429, 503])
def test_failed_or_missing_pages_never_close_a_posting(db_factory, status):
    with db_factory() as session:
        session.add(career_row())
        session.commit()
        report = IngestionRunner(OpportunityStore(session), allow_page_writes=True).run(
            [pilot(listing("robotics"), {"robotics": FixtureResponse(b"", status)})]
        )
        assert not any(issue.code.startswith("official_closure") for issue in report.issues)
        row = session.scalar(select(Opportunity))
        assert (row.is_active, row.inactive_reason, row.missing_runs) == (True, None, 0)


def test_aggregator_snapshots_log_sightings_but_never_hide_an_official_row(store):
    store.upsert(aggregator_record())
    store.upsert(posting_record())  # promoted: the official feed owns the row now
    store.commit()
    row = only_row(store)
    sighting = RawOpportunity(
        source=AGGREGATOR_SOURCE,
        source_id="agg-1",
        source_url=AGGREGATOR_URL,
        title="Software Intern",
        organization="Acme",
        location="Berlin, Germany",
        description="Python software internship.",
    )
    feed = FixtureAdapter(AGGREGATOR_SOURCE, [sighting])
    report = IngestionRunner(store, track_freshness=True).run([feed])
    assert report.source(AGGREGATOR_SOURCE).inactivated == 0
    store.session.refresh(row)
    assert row.is_active and row.missing_runs == 0 and row.source == OFFICIAL_SOURCE
    assert aliases(store)[(AGGREGATOR_SOURCE, "agg-1")].last_seen_at is not None

    empty = FixtureAdapter(AGGREGATOR_SOURCE, [])
    IngestionRunner(store, track_freshness=True).run([empty])
    store.session.refresh(row)
    assert row.is_active and row.missing_runs == 0


def test_rows_written_by_the_previous_backend_without_aliases_still_reconcile(store):
    """During a rolling deploy the old backend keeps inserting rows with no alias rows."""
    old_official = Opportunity(
        source=OFFICIAL_SOURCE, source_id="12345", url=OFFICIAL_URL, **legacy_fields()
    )
    old_aggregated = Opportunity(
        source=AGGREGATOR_SOURCE,
        source_id="agg-2",
        url="https://boards.greenhouse.io/acme-fixture/jobs/222",
        **legacy_fields(),
    )
    store.session.add_all([old_official, old_aggregated])
    store.session.commit()
    assert aliases(store) == {}

    # The same feeds keep updating their own rows, with no alias needed.
    assert store.upsert(posting_record()) == "updated"
    # A secondary sighting of the old official row records the missing alias.
    assert store.upsert(aggregator_record(source_id="agg-9", url=OFFICIAL_URL)) == "duplicate"
    # Promotion adds the old aggregator key it never had as an alias.
    promoted = posting_record(
        source_id="222", url="https://boards.greenhouse.io/acme-fixture/jobs/222"
    )
    assert store.upsert(promoted) == "promoted"
    store.commit()
    assert set(aliases(store)) == {
        (AGGREGATOR_SOURCE, "agg-9"),
        (AGGREGATOR_SOURCE, "agg-2"),
        (OFFICIAL_SOURCE, "222"),
    }
    assert {aliases(store)[key].opportunity_id for key in aliases(store)} == {
        old_official.id,
        old_aggregated.id,
    }
    assert store.session.scalar(select(func.count()).select_from(Opportunity)) == 2


def legacy_fields():
    return dict(
        title="Software Intern",
        organization="Acme",
        location="Berlin, Germany",
        description="Written by the previous backend.",
        deadline=FUTURE,
        opportunity_type="internship",
        is_active=True,
    )
