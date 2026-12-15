"""An employer that reposts the same job on Arbeitnow is listed once.

Arbeitnow gives every posting a new id, so when an employer posts a job again the
old and the new copy are both live and students see it twice (OctoGate's
"Werkstudent IT-System-Management", posted on 11 and on 15 Dec 2026 with the same
text). Their ids and URLs differ, so the normal duplicate check cannot match them.

Two live postings from the same aggregator are the same job when the company, the
title, the place and the whole description text are all equal. A missing description
is never evidence: such rows are left alone. The newest copy stays;
the others are hidden with ``inactive_reason = "reposted"``. Ingestion never shows
a row with that reason again (``OpportunityStore._republishable``).

Only aggregators: an employer's own board may really list two openings with the same
title, and there each one has its own page.
"""

from datetime import UTC, datetime

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from opportunity_api.models import Opportunity

from .dedupe import is_aggregator_source
from .official_coverage import company_key


def hide_reposts(session: Session, now: datetime | None = None) -> int:
    """Hide the older copies of reposted aggregator jobs; return how many were hidden.

    Egress: the first query reads short columns and the description's length. Only the
    few rows that already share company, title, place and length have their text read,
    and the texts must be equal: an equal length alone is not evidence (review on #236).
    Never deletes. Running it again changes nothing. The caller commits.
    """
    now = now or datetime.now(UTC)
    rows = session.execute(
        select(
            Opportunity.id,
            Opportunity.source,
            Opportunity.source_id,
            Opportunity.organization,
            Opportunity.title,
            Opportunity.location,
            Opportunity.created_at,
            func.length(Opportunity.description).label("text_length"),
        ).where(Opportunity.is_active.is_(True))
    ).all()
    candidates: dict[tuple, list] = {}
    for row in rows:
        company = company_key(row.organization)
        if not (is_aggregator_source(row.source) and company and row.title and row.location):
            continue
        if not row.text_length:
            continue  # no description to compare
        key = (row.source, company, row.title.casefold(), row.location.casefold(), row.text_length)
        candidates.setdefault(key, []).append(row)
    pairs = [row.id for group in candidates.values() if len(group) > 1 for row in group]
    texts = (
        dict(
            session.execute(
                select(Opportunity.id, Opportunity.description).where(Opportunity.id.in_(pairs))
            ).all()
        )
        if pairs
        else {}
    )
    older = []
    for group in candidates.values():
        if len(group) < 2:
            continue
        jobs: dict[str, list] = {}
        for row in group:
            jobs.setdefault(texts[row.id], []).append(row)
        for copies in jobs.values():
            # Newest first; the source id breaks a tie so every run keeps the same row.
            copies.sort(key=lambda row: (row.created_at, row.source_id or ""), reverse=True)
            older.extend(row.id for row in copies[1:])
    if older:
        session.execute(
            update(Opportunity)
            .where(Opportunity.id.in_(older))
            .values(is_active=False, inactive_reason="reposted", updated_at=now)
            .execution_options(synchronize_session=False)
        )
    return len(older)
