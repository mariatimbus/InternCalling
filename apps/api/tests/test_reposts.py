"""An employer reposting the same Arbeitnow job is listed once (OctoGate, Dec 2026)."""

from datetime import UTC, datetime

import pytest

from opportunity_api.ingestion.reposts import hide_reposts
from opportunity_api.models import Opportunity
from tests.test_opportunities import make_opportunity

NOW = datetime(2026, 12, 15, tzinfo=UTC)
TITLE = "Werkstudent IT-System-Management / IT & Business (m/w/d)"
PLACE = "33100, Nordrhein-Westfalen, Deutschland"


def octogate(source_id, created, **fields):
    values = (
        dict(
            source="arbeitnow.board",
            organization="OctoGate IT Security Systems GmbH",
            title=TITLE,
            location=PLACE,
            description="Wir suchen dich. " * 40,
            created_at=datetime(2026, 12, created),
        )
        | fields
    )
    return make_opportunity(source_id=source_id, **values)


def store(db_factory, *rows):
    with db_factory() as session:
        session.add_all(rows)
        session.commit()


def states(db_factory, *rows):
    with db_factory() as session:
        found = [session.get(Opportunity, row.id) for row in rows]
        return [(row.is_active, row.inactive_reason) for row in found]


def hide(db_factory):
    with db_factory() as session:
        hidden = hide_reposts(session, NOW)
        session.commit()
    return hidden


def test_the_older_copy_of_a_reposted_job_is_hidden(db_factory):
    old = octogate("werkstudent-it-system-management-it-business-33100-486289", 11)
    new = octogate("werkstudent-it-system-management-it-business-33100-490474", 15)
    store(db_factory, old, new)

    assert hide(db_factory) == 1
    assert states(db_factory, old, new) == [(False, "reposted"), (True, None)]
    with db_factory() as session:
        assert session.get(Opportunity, old.id).updated_at == NOW.replace(tzinfo=None)
    assert hide(db_factory) == 0  # a second run changes nothing


def test_three_copies_keep_only_the_newest(db_factory):
    rows = [octogate(f"job-{day}", day) for day in (3, 11, 15)]
    store(db_factory, *rows)

    assert hide(db_factory) == 2
    assert states(db_factory, *rows) == [(False, "reposted")] * 2 + [(True, None)]


def test_copies_posted_at_the_same_time_keep_the_same_one_every_run(db_factory):
    first, second = octogate("job-a", 15), octogate("job-b", 15)
    store(db_factory, first, second)

    assert hide(db_factory) == 1
    assert states(db_factory, first, second) == [(False, "reposted"), (True, None)]


def test_different_texts_of_the_same_length_both_stay(db_factory):
    # Review on #236: an equal length is not evidence that the texts match.
    data = octogate("job-1", 11, description="Build the data platform.")
    game = octogate("job-2", 15, description="Build the game platform.")
    assert len(data.description) == len(game.description)
    store(db_factory, data, game)

    assert hide(db_factory) == 0
    assert states(db_factory, data, game) == [(True, None), (True, None)]


def test_only_the_copies_with_the_same_text_are_hidden(db_factory):
    old = octogate("job-1", 3, description="Build the data platform.")
    other = octogate("job-2", 11, description="Build the game platform.")
    new = octogate("job-3", 15, description="Build the data platform.")
    store(db_factory, old, other, new)

    assert hide(db_factory) == 1
    assert states(db_factory, old, other, new) == [(False, "reposted"), (True, None), (True, None)]


@pytest.mark.parametrize("text", [None, ""])
def test_rows_without_a_description_are_left_alone(db_factory, text):
    rows = [octogate(f"job-{day}", day, description=text) for day in (11, 15)]
    store(db_factory, *rows)

    assert hide(db_factory) == 0
    assert states(db_factory, *rows) == [(True, None)] * 2


def test_case_and_legal_form_do_not_hide_a_repost(db_factory):
    old = octogate("job-1", 11, organization="octogate it security systems", title=TITLE.upper())
    new = octogate("job-2", 15)
    store(db_factory, old, new)

    assert hide(db_factory) == 1
    assert states(db_factory, old, new) == [(False, "reposted"), (True, None)]


@pytest.mark.parametrize(
    ("other", "why"),
    [
        ({"title": "Werkstudent Marketing (m/w/d)"}, "another job"),
        ({"location": "Paderborn"}, "another place"),
        ({"organization": "Other GmbH"}, "another company"),
        ({"description": "Ein anderer Text."}, "another text"),
        ({"source": "arbeitnow.ch"}, "another board"),
        ({"is_active": False, "inactive_reason": "page_gone"}, "already closed"),
    ],
)
def test_different_postings_both_stay(db_factory, other, why):
    first = octogate("job-1", 11)
    second = octogate("job-2", 15, **other)
    store(db_factory, first, second)

    assert hide(db_factory) == 0, why
    assert states(db_factory, first)[0] == (True, None)


@pytest.mark.parametrize("source", ["greenhouse.optiverus", "official_review_2026_10_19", "test"])
def test_only_aggregator_postings_are_compared(db_factory, source):
    # An employer's own board may really list two openings with the same title.
    rows = [octogate(f"job-{day}", day, source=source) for day in (11, 15)]
    store(db_factory, *rows)

    assert hide(db_factory) == 0
    assert states(db_factory, *rows) == [(True, None)] * 2


def test_rows_without_a_company_or_place_are_left_alone(db_factory):
    rows = [octogate(f"job-{day}", day, location=None) for day in (11, 15)]
    store(db_factory, *rows)

    assert hide(db_factory) == 0


def test_a_hidden_repost_is_not_shown_again_by_ingestion(db_factory):
    from opportunity_api.ingestion.persistence import OpportunityStore

    old = octogate("job-1", 11)
    store(db_factory, old, octogate("job-2", 15))
    hide(db_factory)

    with db_factory() as session:
        row = session.get(Opportunity, old.id)
        republish = OpportunityStore(session, publish=True)._republishable
        assert republish(row, type("Record", (), {"_requires_review": False})()) is False


def test_empty_catalogue(db_factory):
    assert hide(db_factory) == 0
