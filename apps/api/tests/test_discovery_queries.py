"""Offline checks for the manual C6 search templates."""

import re

import pytest

from opportunity_api.ingestion.discovery_queries import (
    DEFAULT_QUERY_LIMIT,
    DOMAINS_PER_QUERY,
    build_queries,
)
from opportunity_api.ingestion.sources.discovery_ats import ATS_SEARCH_HOSTS
from opportunity_api.ingestion.sources.url_verification import CareerURLPolicy


def _policy(hostname):
    return CareerURLPolicy(hostname, "/careers", "/jobs/")


def test_queries_are_deterministic_and_only_use_approved_hosts():
    employers = [_policy("careers.example"), _policy("openings.example")]

    queries = build_queries(employers)

    assert queries == build_queries(reversed(employers))
    hosts = {host for query in queries for host in re.findall(r"site:([a-z0-9.-]+)", query)}
    assert hosts == {"careers.example", "openings.example", *ATS_SEARCH_HOSTS}
    assert all(1 <= query.count("site:") <= DOMAINS_PER_QUERY for query in queries)


def test_queries_include_local_roles_locations_and_each_stem_discipline():
    queries = "\n".join(build_queries())
    for term in (
        "internship",
        "working student",
        "research internship",
        "Werkstudent",
        "Praktikum",
        "Forschungspraktikum",
        "stage",
        "alternance",
        "stage de recherche",
        "Ireland",
        "Dublin",
        "Deutschland",
        "München",
        "France",
        "Grenoble",
        "software engineering",
        "Data Science",
        "électronique",
        "robotics",
        "Automobiltechnik",
        "aéronautique",
        "semiconductor",
        "biotechnologie",
        "Ingenieurforschung",
    ):
        assert f'"{term}"' in queries


def test_duplicate_policies_and_hosts_do_not_duplicate_queries():
    employer = _policy("careers.example")
    same_host = CareerURLPolicy("careers.example", "/internships", "/openings/")
    ats_host = _policy(min(ATS_SEARCH_HOSTS))

    # Exact duplicates and repeated hosts with distinct paths still generate unique queries.
    queries = build_queries([employer, same_host, ats_host, employer])
    assert queries == build_queries([employer, ats_host])
    assert len(queries) == len(set(queries))
    assert all(query.count("site:careers.example") <= 1 for query in queries)


def test_query_limit_and_grouping_keep_large_catalogs_bounded():
    employers = [_policy(f"employer-{index:03d}.example") for index in range(100)]

    queries = build_queries(employers)

    assert len(queries) == DEFAULT_QUERY_LIMIT
    assert build_queries(employers, limit=4) == queries[:4]
    assert build_queries(employers, limit=0) == []


@pytest.mark.parametrize("limit", [-1, DEFAULT_QUERY_LIMIT + 1, True, 1.5])
def test_invalid_query_limits_are_rejected(limit):
    with pytest.raises(ValueError, match="query limit"):
        build_queries(limit=limit)
