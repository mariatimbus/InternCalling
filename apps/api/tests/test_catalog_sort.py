"""Explore can order the public catalog: newest, closing soonest, or company A-Z (Dec 2026).

Until now /opportunities was always newest first, the same order /recommended calls "recent".
"""

from datetime import UTC, datetime, timedelta

import pytest

from tests.test_opportunities import make_opportunity, seed

URL = "/api/v1/opportunities"
NOW = datetime(2026, 12, 14, tzinfo=UTC)


def _catalog(db_factory):
    seed(
        db_factory,
        make_opportunity(
            title="Newest",
            organization="keyrock",
            posted_at=NOW,
            deadline=NOW + timedelta(days=30),
        ),
        make_opportunity(
            title="Closes soon",
            organization="Databricks",
            posted_at=NOW - timedelta(days=5),
            deadline=NOW + timedelta(days=2),
        ),
        make_opportunity(
            title="Open-ended",
            organization="CESI",
            posted_at=NOW - timedelta(days=1),
            deadline=None,
        ),
        make_opportunity(title="Undated", organization="Arm", posted_at=None, deadline=None),
        make_opportunity(
            title="Same company, older",
            organization="Databricks",
            posted_at=NOW - timedelta(days=9),
        ),
    )


def titles(client, **params) -> list[str]:
    response = client.get(URL, params=params)
    assert response.status_code == 200, response.text
    return [item["title"] for item in response.json()["items"]]


def test_default_stays_newest_first(client, db_factory):
    _catalog(db_factory)
    newest = ["Newest", "Open-ended", "Closes soon", "Same company, older", "Undated"]
    assert titles(client) == newest
    assert titles(client, sort="recent") == newest


def test_deadline_puts_the_closing_soonest_first_and_open_ended_last(client, db_factory):
    _catalog(db_factory)
    order = titles(client, sort="deadline")
    assert order[:2] == ["Closes soon", "Newest"]
    # No deadline: last, newest first among them.
    assert order[2:] == ["Open-ended", "Same company, older", "Undated"]


def test_company_is_alphabetical_whatever_the_case(client, db_factory):
    _catalog(db_factory)
    assert titles(client, sort="company") == [
        "Undated",  # Arm
        "Open-ended",  # CESI
        "Closes soon",  # Databricks, newer
        "Same company, older",  # Databricks
        "Newest",  # keyrock
    ]


def test_sort_keeps_filters_totals_and_pages(client, db_factory):
    _catalog(db_factory)
    first = client.get(URL, params={"sort": "company", "page_size": 2}).json()
    second = client.get(URL, params={"sort": "company", "page_size": 2, "page": 2}).json()
    assert first["total"] == second["total"] == 5
    assert [item["title"] for item in first["items"] + second["items"]] == titles(
        client, sort="company"
    )[:4]
    assert titles(client, sort="deadline", search="Databricks") == [
        "Closes soon",
        "Same company, older",
    ]


@pytest.mark.parametrize("sort", ["match", "newest", "", "COMPANY"])
def test_unknown_sort_is_rejected(client, sort):
    assert client.get(URL, params={"sort": sort}).status_code == 422
