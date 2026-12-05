"""When we read a company's own job board, its copies on Arbeitnow are skipped.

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
"""

import re
from functools import cache

from .dedupe import is_aggregator_source


def company_key(name: str | None) -> str:
    """Compare company names loosely: "HelloFresh", "hellofresh" and "Hello Fresh" match."""
    return re.sub(r"[^a-z0-9]+", "", (name or "").casefold())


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
