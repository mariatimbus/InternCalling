"""A deadline written explicitly in the description is used when the feed has none.

Greenhouse, Lever, Ashby and Arbeitnow have no deadline field, so on 8 Dec 2026 only
2 of 196 live postings had one. Several descriptions state it plainly ("Applications
close on 20.12.2026", "Application deadline: January 15, 2027"). Only a date with a
year, right after an application-deadline phrase, is taken; anything that would need
a guess (no year, 10/12/2026, an offer or task deadline) stays unknown.
"""

from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from opportunity_api.ingestion.normalize import deadline_in_text, normalize
from opportunity_api.ingestion.persistence import OpportunityStore
from opportunity_api.ingestion.runner import IngestionRunner
from opportunity_api.models import Opportunity
from tests.test_ingestion_runner import StaticAdapter, make_raw


def day(year, month, date):
    return datetime(year, month, date, tzinfo=UTC)


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        # Phrasings seen in live postings (Ashby, Arbeitnow).
        ("RECRUITMENT PROCESS Applications close on 20.12.2026. We review", day(2026, 12, 20)),
        ("5 months, from March 2027 Application deadline: January 15, 2027 Send", day(2027, 1, 15)),
        ("Application deadline: 30 November 2026\nStart date: 1 March 2027", day(2026, 11, 30)),
        ("Please submit your application by 10th December 2026 (midnight CET).", day(2026, 12, 10)),
        # Other explicit forms.
        ("Apply by 2027-02-01.", day(2027, 2, 1)),
        ("Closing date: Friday, 14 January 2027", day(2027, 1, 14)),
        ("Bewerbungsschluss: 15. Januar 2027", day(2027, 1, 15)),
        ("Bewerbungsfrist bis zum 1. März 2027", day(2027, 3, 1)),
        ("The application deadline is Sept 30, 2027.", day(2027, 9, 30)),
        # The same date stated twice is still one deadline.
        ("Application deadline: 1 March 2027. Apply by 1 March 2027!", day(2027, 3, 1)),
    ],
)
def test_explicit_deadline_is_read(text, expected):
    assert deadline_in_text(text) == expected


@pytest.mark.parametrize(
    "text",
    [
        "Application Deadline is Friday 18th December.",  # no year: would be a guess
        "Closing date: Friday, Jan 14th",
        "Application deadline: 10/12/2026",  # 10 Dec or 12 Oct?
        "Offer Deadline: 1 March 2027",  # about accepting an offer, not applying
        "Task submissions are due with a deadline of 27th December 2026.",
        "Start date: 1 March 2027",  # a date, but not a deadline
        "Application deadline: 31.02.2027",  # not a real day
        # Two different deadlines (e.g. per region): which one applies is unclear.
        "Application deadline: 1 March 2027 (UK). Application deadline: 1 April 2027 (EU).",
        # A second date in the same sentence makes the deadline unclear.
        "Apply before 15 January 2027 (or 20 January 2027 for late entries).",
        "Application deadline: 1 March 2027, interviews on 15 March 2027.",
        "Python internship for students.",
        "",
        None,
    ],
)
def test_anything_that_needs_a_guess_stays_unknown(text):
    assert deadline_in_text(text) is None


def test_html_description_is_read_as_text():
    raw = make_raw(
        "ashby.iceye",
        1,
        deadline_raw=None,
        description="<p>Application deadline: <strong>January 15, 2027</strong></p>",
    )
    result = normalize(raw)
    assert result["deadline"] == day(2027, 1, 15)
    notice = result["_notices"][0]
    assert notice.code == "deadline_from_description"
    assert notice.review is False  # the posting is not held back for review


def test_the_feeds_own_deadline_wins():
    raw = make_raw(
        "greenhouse.acme",
        1,
        deadline_raw="2027-03-01",
        description="Application deadline: 1 April 2027",
    )
    result = normalize(raw)
    assert result["deadline"] == day(2027, 3, 1)
    assert result["_notices"] == []


def test_an_unreadable_feed_deadline_is_not_replaced_by_the_description():
    # The feed did send a deadline; reporting it as unresolved is more honest than
    # silently trusting a different field.
    raw = make_raw(
        "greenhouse.acme", 1, deadline_raw="soon", description="Application deadline: 1 April 2027"
    )
    result = normalize(raw)
    assert result["deadline"] is None
    assert [n.code for n in result["_notices"]] == ["deadline_unresolved"]


def test_the_deadline_is_saved_on_the_posting(db_factory):
    raw = make_raw(
        "arbeitnow.de",
        1,
        deadline_raw=None,
        description="Application deadline: January 15, 2099",
    )
    with db_factory() as session:
        IngestionRunner(OpportunityStore(session)).run([StaticAdapter("arbeitnow.de", [raw])])
        row = session.scalars(select(Opportunity)).one()
        assert row.deadline.date().isoformat() == "2099-01-15"
