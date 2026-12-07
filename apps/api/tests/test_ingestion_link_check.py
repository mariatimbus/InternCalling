"""D3: daily page check of Arbeitnow postings its partial feed no longer lists."""

from datetime import UTC, datetime, timedelta
from email.message import Message
from urllib.error import HTTPError, URLError

from sqlalchemy import select

from opportunity_api.ingestion import link_check
from opportunity_api.ingestion.link_check import check_links
from opportunity_api.models import Opportunity
from tests.test_opportunities import make_opportunity

NOW = datetime(2026, 12, 6, 6, tzinfo=UTC)


class Pages:
    """Answers per URL: a status code, or an exception to raise."""

    def __init__(self, answers):
        self.answers, self.opened = answers, []

    def get_text(self, url):
        self.opened.append(url)
        answer = self.answers[url]
        if isinstance(answer, Exception):
            raise answer
        if answer != 200:
            raise HTTPError(url, answer, "status", Message(), None)
        return "<html></html>"


def seed(db_factory, slug, *, source="arbeitnow.board", seen=NOW - timedelta(days=2), **fields):
    row = make_opportunity(
        source=source,
        source_id=slug,
        url=f"https://www.arbeitnow.com/jobs/companies/acme/{slug}",
        last_seen_at=seen,
        **fields,
    )
    with db_factory() as session:
        session.add(row)
        session.commit()
    return row.url


def rows(db_factory):
    with db_factory() as session:
        return {row.source_id: row for row in session.scalars(select(Opportunity))}


def test_only_410_hides_a_posting(db_factory):
    answers = {
        seed(db_factory, "gone"): 410,
        seed(db_factory, "open"): 200,
        seed(db_factory, "blocked"): 403,
        seed(db_factory, "limited"): 429,
        seed(db_factory, "down"): 503,
        seed(db_factory, "slow"): TimeoutError("timed out"),
        seed(db_factory, "offline"): URLError("no route"),
    }
    with db_factory() as session:
        counts = check_links(session, Pages(answers), now=NOW)
    assert counts == {"checked": 7, "closed": 1, "open": 1, "unknown": 5}
    stored = rows(db_factory)
    assert not stored["gone"].is_active and stored["gone"].inactive_reason == "page_gone"
    for slug in ["open", "blocked", "limited", "down", "slow", "offline"]:
        assert stored[slug].is_active and stored[slug].inactive_reason is None
        assert stored[slug].link_checked_at is not None


def test_every_active_arbeitnow_row_is_checked_even_while_the_feed_lists_it(db_factory):
    # The feed can still list a posting whose page answers 410 (arbeitnow.fr, Dec 2026).
    missing = seed(db_factory, "missing")
    never_seen = seed(db_factory, "never-seen", seen=None)
    in_feed = seed(db_factory, "in-feed", seen=NOW - timedelta(hours=2))
    seed(db_factory, "hidden", is_active=False)
    seed(db_factory, "official", source="greenhouse.acme")
    pages = Pages({missing: 200, never_seen: 200, in_feed: 200})
    with db_factory() as session:
        check_links(session, pages, now=NOW)
    assert sorted(pages.opened) == sorted([missing, never_seen, in_feed])


def test_the_batch_is_bounded_and_rotates(db_factory):
    urls = [seed(db_factory, f"p{i}") for i in range(5)]
    pages = Pages(dict.fromkeys(urls, 200))
    with db_factory() as session:
        check_links(session, pages, now=NOW, limit=3)
    with db_factory() as session:
        check_links(session, pages, now=NOW + timedelta(days=1), limit=3)
    assert len(pages.opened) == 6 and set(pages.opened) == set(urls)


def test_dry_run_writes_nothing(db_factory):
    url = seed(db_factory, "gone")
    with db_factory() as session:
        assert check_links(session, Pages({url: 410}), now=NOW, dry_run=True)["closed"] == 1
    assert rows(db_factory)["gone"].is_active


def test_cli_requires_a_mode(capsys):
    try:
        link_check.main([])
    except SystemExit as exc:
        assert exc.code == 2
