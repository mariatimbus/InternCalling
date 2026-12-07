"""Daily check of Arbeitnow postings that its partial feed no longer lists.

The feed shows only a window of the newest postings, so absence proves nothing
(launch data review, Dec 2026). The posting page does: HTTP 410 means closed and
hides the posting. Any other answer (200, 403, 429, 5xx, timeout) changes nothing.
"""

import argparse
import sys
from datetime import UTC, datetime, timedelta
from urllib.error import HTTPError, URLError

from sqlalchemy import or_, select
from sqlalchemy.orm import defer

from opportunity_api.models import Opportunity

from .database import explicit_database_url, ingestion_session
from .sources.http import PublicJSONClient

DEFAULT_LIMIT = 100


def candidates(session, now: datetime, limit: int):
    """Active Arbeitnow rows not seen in the feed for a day, least recently checked first."""
    return session.scalars(
        select(Opportunity)
        .options(
            defer(Opportunity.description), defer(Opportunity.description_en)
        )  # egress: the check needs only the URL
        .where(
            Opportunity.source.like("arbeitnow%"),
            Opportunity.is_active,
            or_(
                Opportunity.last_seen_at.is_(None),
                Opportunity.last_seen_at < now - timedelta(days=1),
            ),
        )
        .order_by(Opportunity.link_checked_at.asc().nullsfirst(), Opportunity.last_seen_at)
        .limit(limit)
    ).all()


def page_closed(client: PublicJSONClient, url: str) -> bool | None:
    """True for HTTP 410, False when the page opens, None when it could not be checked."""
    try:
        client.get_text(url)
    except HTTPError as exc:
        return True if exc.code == 410 else None
    except (URLError, TimeoutError, ValueError, OSError):
        return None
    return False


def check_links(session, client, *, now=None, limit=DEFAULT_LIMIT, dry_run=False) -> dict:
    now = now or datetime.now(UTC)
    counts = {"checked": 0, "closed": 0, "open": 0, "unknown": 0}
    for row in candidates(session, now, limit):
        closed = page_closed(client, row.url)
        counts["checked"] += 1
        counts["closed" if closed else "open" if closed is False else "unknown"] += 1
        if dry_run:
            continue
        row.link_checked_at = now
        if closed:
            row.is_active = False
            row.inactive_reason = "source_missing"
        session.commit()  # per row, so a later failure keeps the work already done
    return counts


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="check pages; write nothing")
    mode.add_argument("--apply", action="store_true", help="hide postings whose page is gone")
    parser.add_argument("--allow-hosted", action="store_true", help="acknowledge hosted apply")
    parser.add_argument(
        "--limit", type=int, default=DEFAULT_LIMIT, choices=range(1, 501), metavar="1-500"
    )
    args = parser.parse_args(argv)
    with ingestion_session(
        explicit_database_url(), dry_run=args.dry_run, allow_hosted=args.allow_hosted
    ) as session:
        counts = check_links(session, PublicJSONClient(), limit=args.limit, dry_run=args.dry_run)
    print(" ".join(f"{key}={value}" for key, value in counts.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
