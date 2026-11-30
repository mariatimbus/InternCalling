"""Map supported public ATS posting routes to enabled employer tenants."""

import re
from collections.abc import Iterable, Iterator

from ..config import ProviderConfig
from .employers import Employer, EmployerSource
from .url_verification import CareerURLPolicy

_HOSTS_BY_PROVIDER = {
    "greenhouse": ("boards.greenhouse.io", "job-boards.greenhouse.io"),
    "lever": ("jobs.lever.co", "jobs.eu.lever.co"),
    "smartrecruiters": ("jobs.smartrecruiters.com",),
    "ashby": ("jobs.ashbyhq.com",),
}
ATS_SEARCH_HOSTS = tuple(host for hosts in _HOSTS_BY_PROVIDER.values() for host in hosts)
_LEVER_REGIONS = dict(zip(("global", "eu"), _HOSTS_BY_PROVIDER["lever"], strict=True))
_UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
_NUMERIC_ID = re.compile(r"[0-9]{1,32}")


def is_ats_posting_id(source: str, posting_id: str) -> bool:
    """Use native IDs so dry-run comparisons can reuse existing ATS identities."""
    provider = source.partition(".")[0]
    pattern = _UUID if provider in {"lever", "ashby"} else _NUMERIC_ID
    return pattern.fullmatch(posting_id) is not None


def ats_posting_policies(
    employers: Iterable[EmployerSource], providers: ProviderConfig
) -> Iterator[tuple[Employer, CareerURLPolicy]]:
    """Approve single-posting routes only for configured providers and tenants."""
    for employer in employers:
        if not isinstance(employer, Employer):
            continue
        hosts = _HOSTS_BY_PROVIDER.get(employer.provider)
        if not hosts or not employer.enabled or not providers.enabled(employer.provider):
            continue
        if employer.provider == "lever":
            # The employer's configured region determines which tenant is approved.
            hosts = (_LEVER_REGIONS[employer.region],)
        tenant = f"/{employer.identifier}"
        prefix = f"{tenant}/jobs/" if employer.provider == "greenhouse" else f"{tenant}/"
        for host in hosts:
            yield employer, CareerURLPolicy(host, tenant, prefix)
