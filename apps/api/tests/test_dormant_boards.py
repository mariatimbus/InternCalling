"""A board that stays empty stops turning the daily run red (Spotify, Dec 2026).

Spotify's public Lever listing returned no postings from 10 Dec 2026, while its
postings stayed open by direct link. Every run reported source_zero and
source_volume_drop and the scheduled job was red for days, until the board was
disabled by hand. Now:

- the first days of an empty board still turn the run red: it may be an outage;
- after DORMANT_AFTER_DAYS without a single posting the board is "dormant": still
  listed in the summary, as a note, but the job stays green;
- stored postings are never touched because of it;
- a board that lists postings again is normal at once, and a later empty day is red
  again;
- a source that fails to fetch is red whatever its history.
"""

from datetime import UTC, datetime, timedelta

from opportunity_api.ingestion import summary
from opportunity_api.ingestion.freshness import DORMANT_AFTER_DAYS, FreshnessTracker
from opportunity_api.ingestion.report import IngestionReport
from opportunity_api.models import Opportunity
from tests.test_opportunities import make_opportunity

SOURCE = "lever.spotify-fixture"
LAST_POSTINGS = datetime(2026, 12, 9, 5, tzinfo=UTC)


def run(session, *, day, fetched, source_failures=0, seen=()):
    """One daily run, ``day`` days after the last run that listed postings."""
    report = IngestionReport()
    source = report.source(SOURCE)
    source.fetched = fetched
    source.source_failures = source_failures
    now = LAST_POSTINGS + timedelta(days=day)
    observations = [(identity, None) for identity in seen]
    FreshnessTracker(session, clock=lambda: now).assess(SOURCE, observations, source, report)
    return report


def codes(report):
    return {(issue.code, issue.outcome) for issue in report.issues if issue.stage == "health"}


def red(report):
    return bool(summary.source_problems(report.to_dict()))


def last_listed(db_factory):
    """The board listed 40 postings on 9 Dec; we store one of them."""
    with db_factory() as session:
        session.add(
            make_opportunity(
                source=SOURCE,
                source_id="open-by-link",
                title="2027 Summer Internship, Research Scientist",
                location="Stockholm, Sweden",
            )
        )
        session.commit()
        assert not red(run(session, day=0, fetched=40, seen=["open-by-link"]))


def test_the_first_empty_days_still_turn_the_run_red(db_factory):
    last_listed(db_factory)
    with db_factory() as session:
        for day in range(1, DORMANT_AFTER_DAYS):
            report = run(session, day=day, fetched=0)
            assert codes(report) == {("source_zero", "warning"), ("source_volume_drop", "warning")}
            assert red(report), day


def test_after_a_week_the_empty_board_is_only_a_note(db_factory):
    last_listed(db_factory)
    with db_factory() as session:
        report = run(session, day=DORMANT_AFTER_DAYS, fetched=0)
        assert codes(report) == {("source_dormant", "info")}
        assert not red(report)
        # Still visible in the workflow summary, so a person can disable the board.
        assert f"{SOURCE}: source_dormant" in summary.render_report(report.to_dict())


def test_a_dormant_board_leaves_stored_postings_alone(db_factory):
    last_listed(db_factory)
    with db_factory() as session:
        for day in range(1, DORMANT_AFTER_DAYS + 5):
            run(session, day=day, fetched=0)
        row = session.query(Opportunity).filter_by(source_id="open-by-link").one()
        assert row.is_active is True
        assert row.missing_runs == 0


def test_a_board_that_lists_again_is_normal_and_a_new_gap_is_red_again(db_factory):
    last_listed(db_factory)
    with db_factory() as session:
        assert not red(run(session, day=10, fetched=0))  # dormant
        back = run(session, day=11, fetched=12)
        assert codes(back) == set()
        assert red(run(session, day=12, fetched=0))  # one empty day after a healthy one


def test_a_fetch_failure_is_red_even_on_a_dormant_board(db_factory):
    last_listed(db_factory)
    with db_factory() as session:
        report = run(session, day=DORMANT_AFTER_DAYS + 3, fetched=0, source_failures=1)
        assert ("source_dormant", "info") in codes(report)
        assert red(report)


def test_a_board_that_never_listed_anything_is_not_dormant(db_factory):
    # No healthy snapshot yet, so no date to count from: a new or mistyped board.
    with db_factory() as session:
        report = run(session, day=30, fetched=0)
        assert codes(report) == {("source_empty", "warning")}
        assert red(report)
