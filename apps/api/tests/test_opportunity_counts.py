"""M1: active postings per type and country, matching the filtered list totals."""

from fastapi.testclient import TestClient

from opportunity_api.models import OpportunityType
from tests.test_opportunities import make_opportunity, seed

URL = "/api/v1/opportunities"


def test_counts_match_the_filtered_list(client: TestClient, db_factory):
    seed(
        db_factory,
        make_opportunity(country="DE", city="Berlin"),
        make_opportunity(country="DE", is_remote=True),
        make_opportunity(country="NL", opportunity_type=OpportunityType.research),
        make_opportunity(country=None, is_remote=True),
        make_opportunity(country="FR", is_active=False),
        make_opportunity(opportunity_type=OpportunityType.hackathon, is_active=False),
    )
    counts = client.get(URL + "/counts").json()
    assert counts == {
        "types": {"internship": 3, "research": 1},
        "countries": {"DE": 2, "NL": 1},
        "remote": 2,
    }
    for kind, total in counts["types"].items():
        assert client.get(URL, params={"opportunity_type": kind}).json()["total"] == total
    for code, total in counts["countries"].items():
        assert client.get(URL, params={"country": code.lower()}).json()["total"] == total
    assert client.get(URL, params={"remote": "true"}).json()["total"] == counts["remote"]
    both = client.get(URL, params={"country": "DE", "remote": "true"}).json()
    assert both["total"] == 1 and both["items"][0]["is_remote"] is True


def test_country_filter_rejects_non_codes(client: TestClient):
    assert client.get(URL, params={"country": "Germany"}).status_code == 422
