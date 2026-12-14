"""Global ranking regression tests: filtering precedes scoring and pagination."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from opportunity_api.models import OpportunityDegreeLevel
from tests.conftest import auth_headers
from tests.test_opportunities import make_opportunity, seed

URL = "/api/v1/opportunities/recommended"


@pytest.fixture()
def headers(client):
    headers = auth_headers(client, "rank@example.invalid")
    assert (
        client.patch(
            "/api/v1/profile",
            headers=headers,
            json={
                "degree_level": "bachelor",
                "interests": ["python"],
                "study_year": "third",
            },
        ).status_code
        == 200
    )
    # Skills are a requirement the score counts; interests are not.
    skills = client.put("/api/v1/profile/skills", headers=headers, json={"names": ["python"]})
    assert skills.status_code == 200
    return headers


def test_ranking_is_global_not_page_local(client, db_factory, headers):
    weak = [make_opportunity(title=f"General internship {i}") for i in range(25)]
    best = make_opportunity(title="Python internship")
    seed(db_factory, *weak, best)
    result = client.get(URL, headers=headers, params={"page_size": 12}).json()
    assert result["total"] == 26
    assert result["items"][0]["opportunity"]["id"] == str(best.id)
    ids = []
    for page in range(1, 4):
        data = client.get(URL, headers=headers, params={"page_size": 12, "page": page}).json()
        ids.extend(item["opportunity"]["id"] for item in data["items"])
    assert len(set(ids)) == len(ids) == 26
    assert client.get(URL, headers=headers, params={"page_size": 12}).json() == result
    assert client.get(URL, headers=headers, params={"page": 99}).json()["items"] == []


def test_excludes_mismatch_inactive_expired_but_preserves_unknown(client, db_factory, headers):
    unknown = make_opportunity(title="Unknown requirements")
    seed(
        db_factory,
        unknown,
        make_opportunity(is_active=False),
        make_opportunity(deadline=datetime.now(UTC) - timedelta(days=1)),
        make_opportunity(degree_level=OpportunityDegreeLevel.master),
        make_opportunity(study_year=[1]),
    )
    result = client.get(URL, headers=headers).json()
    assert result["total"] == 1
    item = result["items"][0]
    assert item["opportunity"]["id"] == str(unknown.id)
    assert item["match"]["eligibility"] in ("unknown", "possibly_eligible")
    assert any(rule["status"] == "unknown" for rule in item["eligibility"]["reasons"])
    assert set(item["match"]["components"]) == {
        "skills",
        "field_fit",
        "languages",
        "experience",
        "eligibility",
        "location",
        "ai",
    }


def test_all_opportunities_include_mismatches_last(client, db_factory, headers):
    fit = make_opportunity(title="Python internship")
    master = make_opportunity(title="Master only", degree_level=OpportunityDegreeLevel.master)
    seed(db_factory, fit, master, make_opportunity(is_active=False))
    result = client.get(URL, headers=headers, params={"include_ineligible": "true"}).json()
    assert result["total"] == 2  # still only active postings
    assert [i["opportunity"]["id"] for i in result["items"]] == [str(fit.id), str(master.id)]
    assert result["items"][1]["match"]["eligibility"] == "not_eligible"


def test_filters_apply_before_ranking(client, db_factory, headers):
    seed(
        db_factory,
        make_opportunity(title="Python intern", location="Paris", study_year=[3]),
        make_opportunity(title="General intern", location="Berlin", study_year=[3]),
    )
    result = client.get(URL, headers=headers, params={"location": "Berlin", "study_year": 3}).json()
    assert result["total"] == 1
    assert result["items"][0]["opportunity"]["location"] == "Berlin"
    assert client.get(URL, headers=headers, params={"search": "absent"}).json()["total"] == 0


def test_ties_use_uuid_not_insertion_order(client, db_factory, headers):
    first = make_opportunity(id=uuid.UUID(int=1))
    last = make_opportunity(id=uuid.UUID(int=2))
    seed(db_factory, last, first)
    result = client.get(URL, headers=headers).json()
    assert [item["opportunity"]["id"] for item in result["items"]] == [str(first.id), str(last.id)]


def test_recommendations_are_personalized_and_require_auth(client, db_factory, headers):
    job = make_opportunity(degree_level=OpportunityDegreeLevel.master)
    seed(db_factory, job)
    other = auth_headers(client, "other@example.invalid")
    client.patch("/api/v1/profile", headers=other, json={"degree_level": "master"})
    assert client.get(URL).status_code == 401
    assert client.get(URL, headers=headers).json()["total"] == 0
    assert client.get(URL, headers=other).json()["total"] == 1
    assert client.get(URL, headers=other, params={"page_size": 101}).status_code == 422


def test_text_filters_and_unstated_degree_or_year_stay_visible(client, db_factory, headers):
    now = datetime.now(UTC)
    seed(
        db_factory,
        make_opportunity(title="Python Developer Intern", location="Berlin, Remote", posted_at=now),
        make_opportunity(
            title="Werkstudent Data Analytics",
            description="Hybrid work, 20 hours per week.",
            location="Munich",
            posted_at=now - timedelta(days=10),
        ),
        make_opportunity(
            title="Hardware Intern",
            description="Prior experience with FPGA is required.",
            location="Delft",
            degree_level=OpportunityDegreeLevel.master,
        ),
    )

    def titles(**params):
        result = client.get(URL, headers=headers, params=params).json()
        return sorted(item["opportunity"]["title"] for item in result["items"])

    assert titles(work_model="remote") == ["Python Developer Intern"]
    assert titles(work_model="hybrid") == ["Werkstudent Data Analytics"]
    assert titles(work_model="onsite") == []  # the master-only posting is not eligible anyway
    assert titles(schedule="part_time") == ["Werkstudent Data Analytics"]
    assert titles(field="data") == ["Werkstudent Data Analytics"]
    assert titles(posted_within=7) == ["Python Developer Intern"]
    assert titles(no_experience="true") == ["Python Developer Intern", "Werkstudent Data Analytics"]
    # Degree and study-year filters hide only postings that state something else.
    assert titles(degree_level="bachelor") == [
        "Python Developer Intern",
        "Werkstudent Data Analytics",
    ]
    assert client.get(URL, headers=headers, params={"work_model": "office"}).status_code == 422


def test_sort_options(client, db_factory, headers):
    now = datetime.now(UTC)
    seed(
        db_factory,
        make_opportunity(
            title="Python strong", organization="Zeta", posted_at=now - timedelta(days=5)
        ),
        make_opportunity(
            title="Old",
            organization="Alpha",
            posted_at=now - timedelta(days=30),
            deadline=now + timedelta(days=2),
        ),
        make_opportunity(
            title="New", organization="Mid", posted_at=now, deadline=now + timedelta(days=20)
        ),
        make_opportunity(title="Undated", organization=None),
    )

    def titles(sort):
        result = client.get(URL, headers=headers, params={"sort": sort}).json()
        return [item["opportunity"]["title"] for item in result["items"]]

    assert titles("match")[0] == "Python strong"  # the profile has the python skill
    assert titles("recent") == ["New", "Python strong", "Old", "Undated"]
    assert titles("deadline")[:2] == ["Old", "New"]  # open-ended postings come last
    assert titles("company")[:3] == ["Old", "New", "Python strong"]  # Alpha, Mid, Zeta
    assert client.get(URL, headers=headers, params={"sort": "random"}).status_code == 422


def test_country_filter_finds_what_location_text_misses(client, db_factory, headers):
    """Jobs' Location field searched the text, so "Germany" missed "München" (Dec 2026)."""
    seed(
        db_factory,
        make_opportunity(title="Python intern", location="Berlin, Germany", country="DE"),
        make_opportunity(title="Data intern", location="München", country="DE"),
        make_opportunity(title="ML intern", location="Deutschland", country="DE"),
        make_opportunity(title="Web intern", location="Amsterdam, Nederland", country="NL"),
        make_opportunity(title="Remote intern", location="Remote", country=None),
    )

    def titles(**params):
        result = client.get(URL, headers=headers, params=params).json()
        assert result["total"] == len(result["items"])
        return sorted(item["opportunity"]["title"] for item in result["items"])

    assert titles(location="Germany") == ["Python intern"]
    assert titles(country="DE") == ["Data intern", "ML intern", "Python intern"]
    assert titles(country="de") == titles(country="DE")
    assert titles(country="NL") == ["Web intern"]
    assert titles(country="FR") == []
    assert titles(country="DE", location="München") == ["Data intern"]


@pytest.mark.parametrize("country", ["DEU", "D", "1E", "Germany"])
def test_country_must_be_a_two_letter_code(client, headers, country):
    assert client.get(URL, headers=headers, params={"country": country}).status_code == 422
