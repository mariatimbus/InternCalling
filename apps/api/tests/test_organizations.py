"""Company pages: an exact ``organization`` filter and the list of employers (Dec 2026).

Until now the web app read the whole public catalog page by page and grouped it by
organization itself, and a company page found its roles with a substring ``search``.
"""

from datetime import UTC, datetime, timedelta

from opportunity_api.models import OpportunityType
from tests.test_opportunities import make_opportunity, seed
from tests.test_recommendations import headers  # noqa: F401  (pytest fixture)

LIST = "/api/v1/opportunities"
ORGANIZATIONS = "/api/v1/opportunities/organizations"
RECOMMENDED = "/api/v1/opportunities/recommended"

NOW = datetime(2026, 12, 10, tzinfo=UTC)


def _catalog(db_factory):
    seed(
        db_factory,
        make_opportunity(
            title="Data intern",
            organization="Databricks",
            country="NL",
            city="Amsterdam",
            posted_at=NOW,
        ),
        make_opportunity(
            title="ML intern",
            organization="Databricks",
            country="DE",
            city="Berlin",
            posted_at=NOW - timedelta(days=3),
        ),
        make_opportunity(
            title="Platform intern",
            organization="databricks ",
            country="NL",
            city="Amsterdam",
            posted_at=NOW - timedelta(days=9),
        ),
        # "search" would also match these: a substring, not the same employer.
        make_opportunity(title="Analyst intern", organization="Databricks Partners Ltd"),
        make_opportunity(title="Research intern", organization="CESI", country="FR"),
        make_opportunity(title="Closed intern", organization="CESI", is_active=False),
        make_opportunity(title="Anonymous intern", organization=None),
    )


def titles(response) -> list[str]:
    assert response.status_code == 200, response.text
    items = response.json()["items"]
    assert response.json()["total"] == len(items)
    return sorted(item.get("title") or item["opportunity"]["title"] for item in items)


def test_organization_filter_is_exact_not_a_substring(client, db_factory):
    _catalog(db_factory)
    databricks = ["Data intern", "ML intern", "Platform intern"]
    assert titles(client.get(LIST, params={"organization": "Databricks"})) == databricks
    assert titles(client.get(LIST, params={"organization": "  DATABRICKS "})) == databricks
    assert len(titles(client.get(LIST, params={"search": "Databricks"}))) == 4
    assert titles(client.get(LIST, params={"organization": "CESI"})) == ["Research intern"]
    assert titles(client.get(LIST, params={"organization": "Unknown GmbH"})) == []
    assert len(titles(client.get(LIST, params={"organization": ""}))) == 6


def test_organization_combines_with_the_other_filters(client, db_factory):
    _catalog(db_factory)
    params = {"organization": "databricks", "country": "NL"}
    assert titles(client.get(LIST, params=params)) == ["Data intern", "Platform intern"]
    params = {"organization": "CESI", "opportunity_type": OpportunityType.research.value}
    assert titles(client.get(LIST, params=params)) == []


def test_recommended_takes_the_same_organization_filter(client, db_factory, headers):  # noqa: F811
    _catalog(db_factory)
    params = {"organization": "Databricks", "include_ineligible": "true"}
    response = client.get(RECOMMENDED, headers=headers, params=params)
    assert titles(response) == ["Data intern", "ML intern", "Platform intern"]


def test_organizations_lists_each_employer_once(client, db_factory):
    _catalog(db_factory)
    response = client.get(ORGANIZATIONS)
    assert response.status_code == 200
    body = response.json()
    assert [entry["name"] for entry in body] == ["Databricks", "CESI", "Databricks Partners Ltd"]

    databricks = body[0]
    assert databricks["roles"] == 3
    assert databricks["countries"] == ["NL", "DE"]
    assert databricks["cities"] == ["Amsterdam", "Berlin"]
    assert databricks["latest_posted_at"].startswith("2026-12-10")

    cesi = body[1]
    assert cesi["roles"] == 1  # the inactive posting is not counted
    assert cesi["cities"] == []
    assert body[2]["latest_posted_at"] is None


def test_organizations_counts_match_the_filtered_list(client, db_factory):
    _catalog(db_factory)
    for entry in client.get(ORGANIZATIONS).json():
        listed = client.get(LIST, params={"organization": entry["name"], "page_size": 100})
        assert listed.json()["total"] == entry["roles"], entry["name"]


def test_organizations_is_empty_without_postings(client):
    assert client.get(ORGANIZATIONS).json() == []


def test_organization_is_bounded(client):
    response = client.get(LIST, params={"organization": "x" * 256})
    assert response.status_code == 422


def test_every_listed_name_finds_its_roles_even_with_inner_spaces(client, db_factory):
    """Bianca's review of #228: the list collapsed inner spaces but the filter did not,
    so "Foo  Bar" was listed with roles the filter could not find."""
    seed(
        db_factory,
        make_opportunity(title="One", organization="Foo  Bar"),
        make_opportunity(title="Two", organization="Foo  Bar "),
        make_opportunity(title="Three", organization="Foo Bar"),
    )
    listed = client.get(ORGANIZATIONS).json()
    assert sorted((entry["name"], entry["roles"]) for entry in listed) == [
        ("Foo  Bar", 2),
        ("Foo Bar", 1),
    ]
    for entry in listed:
        found = client.get(LIST, params={"organization": entry["name"]}).json()["total"]
        assert found == entry["roles"], entry["name"]
