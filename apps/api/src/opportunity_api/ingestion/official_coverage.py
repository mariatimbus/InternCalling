"""When we read a company's own job board, other copies of its postings are hidden.

Why this exists
---------------
Arbeitnow is a job aggregator. It republishes postings from many companies,
including companies whose job boards we already read directly (Databricks,
HelloFresh, Doctolib, ...). Its links point to arbeitnow.com, not to the
employer, so the normal duplicate check (same provider ID or same URL) can never
match the two copies, and students saw the same internship twice.

The rule is simple: if an Arbeitnow posting belongs to a company that is enabled
in ``sources/employers.json`` with its own ATS feed, we keep only the official
copy. Everything else from Arbeitnow is ingested exactly as before.

The same holds for the hand-curated postings of the first seed (C2). Each one
stores the employer's own job id, for example ``stripe:8130807``. When the
employer's official feed publishes that same job (source ``greenhouse.stripe``,
id ``8130807``), the curated copy is hidden by ``hide_curated_copies``: the
official copy is checked every day, the curated one is not. See below.
Some curated rows have no job id, only the employer's own page (Optiver's
"Software Engineer Internship (2027 Start)" in Amsterdam). For those, the same
company, the same title and the same city are the shared evidence.
"""

import re
from datetime import UTC, datetime
from functools import cache

from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session

from opportunity_api.models import Opportunity

from .dedupe import is_aggregator_source, is_official_source
from .normalize import LEGAL_FORMS
from .seed import SOURCES as CURATED_SOURCES


def company_key(name: str | None) -> str:
    """Compare company names loosely: "HelloFresh", "hellofresh" and "Hello Fresh" match.

    A legal form at the end is ignored too, so Arbeitnow's "Pennylane SAS" matches the
    "Pennylane" board in the registry. A name that is only a legal form stays as it is.
    """
    words = (name or "").split()
    while len(words) > 1 and words[-1].casefold() in LEGAL_FORMS:
        words.pop()
    return re.sub(r"[^a-z0-9]+", "", " ".join(words).casefold())


@cache
def official_companies() -> frozenset[str]:
    """Names of the companies whose own job board we read (enabled ATS employers only)."""
    # Imported here to keep this module free of import cycles with the adapters.
    from .sources.employers import Employer, load_employers

    keys = set()
    for employer in load_employers():
        if isinstance(employer, Employer) and employer.enabled and employer.provider != "arbeitnow":
            keys.add(company_key(employer.name))
            keys.add(company_key(employer.identifier))
    keys.discard("")
    return frozenset(keys)


def covered_by_official_source(source: str, organization: str | None) -> bool:
    """True for an aggregator posting from a company we already read directly."""
    key = company_key(organization)
    return is_aggregator_source(source) and bool(key) and key in official_companies()


def curated_job(source_id: str | None) -> tuple[str, str] | None:
    """Split a curated row's official id into ``(prefix, job id)``, or ``None``.

    The prefix is the employer (``stripe:8130807``) or the ATS platform
    (``greenhouse:4696941101``, ``lever:<uuid>``), as written during the C2 review.
    Curated rows without an official id (only a URL hash) return ``None``.
    """
    prefix, colon, job = (source_id or "").partition(":")
    if not colon or not prefix or not job or prefix == "sha256":
        return None
    return prefix.casefold(), job


def is_official_copy(curated: tuple[str, str], source: str, source_id: str) -> bool:
    """True when the official row ``(source, source_id)`` is the same job as ``curated``.

    Official sources are named ``<platform>.<employer>``. The job ids must be equal
    and the curated prefix must name that platform or that employer, so equal ids
    from two different companies never match.
    """
    prefix, job = curated
    platform, _, employer = source.partition(".")
    return is_official_source(source) and source_id == job and prefix in {platform, employer}


def is_same_posting(curated, official) -> bool:
    """True when two rows show the same job: same company, same title, same city.

    For curated rows without an official job id. All three must be present and equal,
    so a company's internship in another city (Optiver Amsterdam / Optiver London)
    is a different posting and stays.
    """
    company = company_key(curated.organization)
    city = (curated.city or "").casefold()
    return (
        bool(company and city and curated.title)
        and company_key(official.organization) == company
        and (official.city or "").casefold() == city
        and official.title == curated.title
    )


def hide_curated_copies(session: Session, now: datetime | None = None) -> int:
    """Hide every live curated posting that an official feed also publishes.

    The official feed publishes it when it has the curated job id (``is_official_copy``)
    or, for any curated row, the same company, title and city (``is_same_posting``).
    Returns how many were hidden. Only short columns are read (no descriptions,
    to keep database egress low). Never deletes: the row, its saved applications
    and its history stay, with ``inactive_reason = "official_copy"``. Running it
    again changes nothing. The caller commits.

    A hidden curated row is not shown again when the official posting later closes:
    both rows are the same job, and the employer's own feed has just said that job
    is closed. Showing the curated copy would advertise a closed internship.
    """
    now = now or datetime.now(UTC)
    columns = (
        Opportunity.id,
        Opportunity.source,
        Opportunity.source_id,
        Opportunity.organization,
        Opportunity.title,
        Opportunity.city,
    )
    curated = session.execute(
        select(*columns).where(
            Opportunity.is_active.is_(True), Opportunity.source.in_(CURATED_SOURCES)
        )
    ).all()
    if not curated:
        return 0
    jobs = {row.id: key for row in curated if (key := curated_job(row.source_id))}
    official = [
        row
        for row in session.execute(
            select(*columns).where(
                Opportunity.is_active.is_(True),
                or_(
                    Opportunity.source_id.in_({job for _, job in jobs.values()}),
                    Opportunity.title.in_({row.title for row in curated}),
                ),
            )
        )
        if is_official_source(row.source)
    ]
    copies = [
        row.id
        for row in curated
        if any(
            (row.id in jobs and is_official_copy(jobs[row.id], other.source, other.source_id))
            or is_same_posting(row, other)
            for other in official
        )
    ]
    if copies:
        session.execute(
            update(Opportunity)
            .where(Opportunity.id.in_(copies))
            .values(is_active=False, inactive_reason="official_copy", updated_at=now)
            .execution_options(synchronize_session=False)
        )
    return len(copies)
