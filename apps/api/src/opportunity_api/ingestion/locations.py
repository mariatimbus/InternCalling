"""Re-apply the place and company-name rules to stored postings (D1).

Ingestion derives country, city and is_remote and cleans the company name for every
posting it writes. Arbeitnow only sends its newest postings, so a row that left the
feed but is still live never meets a rule added later ("ofinto ag", "Birr" without
Switzerland). This backfills those rows. Idempotent.
"""

import argparse
import sys

from sqlalchemy import select, update

from opportunity_api.models import Opportunity

from .countries import parse_location
from .database import explicit_database_url, ingestion_session
from .normalize import clean_company


def backfill(session, *, dry_run=False) -> int:
    """Rows whose place columns or company name differ from the rules; written unless dry run."""
    columns = (
        Opportunity.id,
        Opportunity.location,
        Opportunity.url,  # an Arbeitnow country site fills a missing country
        Opportunity.country,
        Opportunity.city,
        Opportunity.is_remote,
        Opportunity.organization,
    )  # egress: never the description
    stale = []
    for row in session.execute(select(*columns)):
        changes = {}
        place = parse_location(row.location, row.url)
        if place != (row.country, row.city, row.is_remote):
            changes.update(country=place[0], city=place[1], is_remote=place[2])
        organization = clean_company(row.organization)
        if organization and organization != row.organization:
            changes["organization"] = organization
        if changes:
            stale.append((row.id, changes))
    if not dry_run:
        for row_id, changes in stale:
            session.execute(update(Opportunity).where(Opportunity.id == row_id).values(**changes))
        session.commit()
    return len(stale)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="count rows; write nothing")
    mode.add_argument("--apply", action="store_true", help="write the corrected columns")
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
