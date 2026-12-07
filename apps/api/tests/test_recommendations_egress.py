"""Jobs recommendations read posting text from the database only when it changed.

Every byte read from Supabase counts as egress. Until Dec 2026 each
``/opportunities/recommended`` request read every active posting with its full
description and English translation (about 1 MB at 180 postings), once per Jobs
visit, per "load more" and after every save. The project went over its free quota.
These tests keep the scoring text in the per-process cache (``api/candidates.py``)
and the full rows limited to the returned page.
"""

import pytest
from sqlalchemy import event, update

from opportunity_api.api.candidates import CandidateCache
from opportunity_api.models import Opportunity
from tests.conftest import auth_headers
from tests.test_opportunities import make_opportunity, seed

URL = "/api/v1/opportunities/recommended"


@pytest.fixture()
def headers(client):
    headers = auth_headers(client, "egress@example.invalid")
    skills = client.put("/api/v1/profile/skills", headers=headers, json={"names": ["python"]})
    assert skills.status_code == 200
    return headers


def selects(db_factory, action):
    """Run ``action`` and return the SELECT statements that touched opportunities."""
    engine = db_factory.kw["bind"]
    statements = []

    def listener(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().upper().startswith("SELECT") and "opportunities" in statement:
            statements.append(statement)

    event.listen(engine, "before_cursor_execute", listener)
    try:
        result = action()
    finally:
        event.remove(engine, "before_cursor_execute", listener)
    return result, statements


def scoring_reads(statements):
    """Statements that read posting text for scoring: description, but no translation."""
    return [
        s
        for s in statements
        if "opportunities.description" in s and "opportunities.description_en" not in s
    ]


def page_reads(statements):
    """Statements that read full rows (with the translation): only the returned page."""
    return [s for s in statements if "opportunities.description_en" in s]


def test_second_request_reads_no_posting_text(client, db_factory, headers):
    seed(db_factory, *[make_opportunity(description=f"Python role {i}") for i in range(30)])

    first, cold = selects(db_factory, lambda: client.get(URL, headers=headers).json())
    second, warm = selects(db_factory, lambda: client.get(URL, headers=headers).json())

    assert second == first
    assert len(scoring_reads(cold)) == 1
    assert scoring_reads(warm) == []
    # The filter query itself never selects the text.
    assert all("opportunities.description" not in s for s in warm if s not in page_reads(warm))


def test_load_more_reads_only_its_own_page(client, db_factory, headers):
    seed(db_factory, *[make_opportunity(description="Python") for _ in range(30)])
    client.get(URL, headers=headers, params={"page_size": 12})

    data, statements = selects(
        db_factory,
        lambda: client.get(URL, headers=headers, params={"page_size": 12, "page": 2}).json(),
    )

    assert len(data["items"]) == 12
    assert scoring_reads(statements) == []
    assert len(page_reads(statements)) == 1


def test_changed_posting_is_read_again_and_scored_fresh(client, db_factory, headers):
    plain = make_opportunity(title="Internship A", description="Office work")
    other = make_opportunity(title="Internship B", description="Office work")
    seed(db_factory, plain, other)
    before = client.get(URL, headers=headers).json()
    assert before["items"][0]["match"]["components"]["skills"] == 0

    with db_factory() as session:
        row = session.get(Opportunity, plain.id)
        row.description = "You will write Python every day."  # the ORM stamps updated_at
        session.commit()

    after, statements = selects(db_factory, lambda: client.get(URL, headers=headers).json())

    top = after["items"][0]
    assert top["opportunity"]["id"] == str(plain.id)
    assert top["opportunity"]["description"] == "You will write Python every day."
    assert top["match"]["components"]["skills"] > 0
    assert len(scoring_reads(statements)) == 1  # one query, for the changed posting only


def test_hidden_posting_leaves_the_list_without_waiting_for_the_cache(client, db_factory, headers):
    gone, kept = make_opportunity(), make_opportunity()
    seed(db_factory, gone, kept)
    assert client.get(URL, headers=headers).json()["total"] == 2

    with db_factory() as session:
        session.execute(
            update(Opportunity).where(Opportunity.id == gone.id).values(is_active=False)
        )
        session.commit()

    result = client.get(URL, headers=headers).json()
    assert result["total"] == 1
    assert result["items"][0]["opportunity"]["id"] == str(kept.id)


def test_page_shows_the_english_translation(client, db_factory, headers):
    from opportunity_api.catalog_presentation import source_hash

    posting = make_opportunity(title="Praktikum Software", description="Du schreibst Python.")
    posting.title_en = "Software internship"
    posting.description_en = "You write Python."
    posting.translated_hash = source_hash(posting.title, posting.description)
    seed(db_factory, posting)

    item = client.get(URL, headers=headers).json()["items"][0]["opportunity"]
    assert item["title"] == "Software internship"
    assert item["description"] == "You write Python."


def test_entries_expire_after_the_ttl(db_factory):
    posting = make_opportunity(description="Python")
    seed(db_factory, posting)
    cache = CandidateCache(ttl=-1)  # every entry is already too old

    with db_factory() as session:
        stamps = [(posting.id, session.get(Opportunity, posting.id).updated_at)]
        cache.candidates(session, stamps)
        _, statements = selects(db_factory, lambda: cache.candidates(session, stamps))

    assert len(scoring_reads(statements)) == 1


def test_cache_starts_again_when_full(db_factory):
    postings = [make_opportunity() for _ in range(3)]
    seed(db_factory, *postings)
    cache = CandidateCache(max_entries=2)

    with db_factory() as session:
        stamps = [(p.id, session.get(Opportunity, p.id).updated_at) for p in postings]
        found = cache.candidates(session, stamps)

    assert [c.id for c in found] == [p.id for p in postings]
    assert len(cache._entries) <= 3
