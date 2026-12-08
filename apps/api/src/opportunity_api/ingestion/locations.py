"""Fill country, city and is_remote of stored postings from their location text (D1).

Ingestion derives them for every posting it writes; this backfills rows written
before that, including postings their feed no longer lists. Idempotent.
"""

import argparse
import sys

from sqlalchemy import select, update

from opportunity_api.models import Opportunity

from .countries import parse_location
from .database import explicit_database_url, ingestion_session


def backfill(session, *, dry_run=False) -> int:
    """Rows whose derived place columns differ from their location; written unless dry run."""
    columns = (
        Opportunity.id,
        Opportunity.location,
        Opportunity.url,  # an Arbeitnow country site fills a missing country
        Opportunity.country,
        Opportunity.city,
        Opportunity.is_remote,
    )  # egress: never the description
    stale = [
        (row.id, derived)
        for row in session.execute(select(*columns))
        if (derived := parse_location(row.location, row.url))
        != (row.country, row.city, row.is_remote)
    ]
    if not dry_run:
        for row_id, (country, city, remote) in stale:
            session.execute(
                update(Opportunity)
                .where(Opportunity.id == row_id)
                .values(country=country, city=city, is_remote=remote)
            )
        session.commit()
    return len(stale)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="count rows; write nothing")
    mode.add_argument("--apply", action="store_true", help="write the derived columns")
    parser.add_argument("--allow-hosted", action="store_true", help="acknowledge hosted apply")
    args = parser.parse_args(argv)
    with ingestion_session(
        explicit_database_url(), dry_run=args.dry_run, allow_hosted=args.allow_hosted
    ) as session:
        count = backfill(session, dry_run=args.dry_run)
    print(f"{'would update' if args.dry_run else 'updated'} {count} postings")
    return 0


if __name__ == "__main__":
    sys.exit(main())
