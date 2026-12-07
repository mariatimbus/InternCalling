"""Offline tests for the Ashby and Arbeitnow sources and the SmartRecruiters fast path."""

import pytest

from opportunity_api.ingestion.scope import assess_scope
from opportunity_api.ingestion.sources.ats import (
    ArbeitnowAdapter,
    AshbyAdapter,
    SmartRecruitersAdapter,
)
from opportunity_api.ingestion.sources.employers import Employer, load_employers


class Client:
    def __init__(self, *responses):
        self.responses, self.urls = list(responses), []

    def get(self, url):
        self.urls.append(url)
        return self.responses.pop(0)


def employer(provider, identifier="fixture"):
    return Employer(
        name="Fixture Employer",
        provider=provider,
        identifier=identifier,
        careers_url="https://example.org/careers",
        enabled=True,
    )


def test_ashby_maps_locations_remote_and_skips_unlisted():
    job = {
        "id": "a1",
        "title": "Software Engineering Intern",
        "location": "Berlin",
        "secondaryLocations": [{"location": "Amsterdam"}],
        "address": {"postalAddress": {"addressCountry": "Germany"}},
        "workplaceType": "Remote",
        "isListed": True,
        "jobUrl": "https://jobs.ashbyhq.com/fixture/a1",
        "descriptionPlain": "Python",
    }
    hidden = dict(job, id="a2", isListed=False)
    adapter = AshbyAdapter(employer("ashby"), Client({"jobs": [job, hidden]}))
    [record] = list(adapter.fetch())
    assert adapter.endpoint == "https://api.ashbyhq.com/posting-api/job-board/fixture"
    assert record.location == "Berlin, Amsterdam, Germany, Remote"
    assert (record.source_id, record.organization) == ("a1", "Fixture Employer")
    assert record.source_url == "https://jobs.ashbyhq.com/fixture/a1"


def test_arbeitnow_paginates_dedupes_and_keeps_the_real_company():
    row = {
        "slug": "intern-1",
        "company_name": "Acme GmbH",
        "title": "Data Science Intern",
        "description": "<p>SQL</p>",
        "remote": True,
        "url": "https://www.arbeitnow.com/jobs/companies/acme/intern-1",
        "location": "Munich",
    }
    second = dict(row, slug="intern-2", remote=False, location="")
    client = Client(
        {"data": [row], "links": {"next": "page=2"}},
        {"data": [row, second], "links": {"next": None}},
    )
    adapter = ArbeitnowAdapter(employer("arbeitnow", "board"), client)
    records = list(adapter.fetch())
    assert [r.source_id for r in records] == ["intern-1", "intern-2"]
    assert records[0].organization == "Acme GmbH"
    assert records[0].location == "Munich, Remote" and records[1].location is None
    assert client.urls[1].endswith("?page=2")


def test_smartrecruiters_fetches_details_only_for_student_titles():
    detail = {
        "id": "s1",
        "name": "Software Intern",
        "applyUrl": "https://jobs.smartrecruiters.com/Fixture/s1",
        "location": {"city": "Cluj-Napoca", "country": "ro"},
        "jobAd": {"sections": {"jobDescription": {"text": "Python"}}},
    }
    page = {
        "content": [
            {"id": "s1", "name": "Software Intern"},
            {"id": "s2", "name": "Senior Sales Manager", "location": {"city": "Berlin"}},
        ],
        "totalFound": 2,
    }
    client = Client(page, detail)
    records = list(SmartRecruitersAdapter(employer("smartrecruiters", "Fixture"), client).fetch())
    assert len(client.urls) == 2  # list page + one detail, not one per posting
    assert records[0].location == "Cluj-Napoca, Romania"
    assert records[1].source_url == "https://jobs.smartrecruiters.com/Fixture/s2"
    assert not assess_scope(records[1].title, None, records[1].location).accepted


@pytest.mark.parametrize(
    ("location", "accepted"),
    [("Remote", True), ("Remote - US only", False), ("Berlin, Remote", True)],
)
def test_remote_scope(location, accepted):
    assert assess_scope("Backend Intern", "Python", location).accepted is accepted


def test_registry_has_new_providers_and_no_duplicates():
    employers = load_employers()
    providers = {e.provider for e in employers}
    assert {"ashby", "arbeitnow", "greenhouse", "lever", "smartrecruiters"} <= providers
    assert len({e.source_name for e in employers}) == len(employers)


def test_overlong_location_lists_are_shortened_not_dropped():
    job = {
        "id": "a1",
        "title": "Data Intern",
        "location": "; ".join(f"City {i}, Country" for i in range(40)),
        "jobUrl": "https://jobs.ashbyhq.com/fixture/a1",
    }
    [record] = list(AshbyAdapter(employer("ashby"), Client({"jobs": [job]})).fetch())
    assert len(record.location) <= 255 and record.location.endswith("...")


@pytest.mark.parametrize(
    ("title", "location", "code"),
    [
        ("Software Engineering Intern", "Berlin", "in_scope"),
        ("Software Engineering Intern", "Amsterdam, Noord-Holland, Nederland", "in_scope"),
        ("Software Engineering Intern", "Zurich, CH", "in_scope"),
        ("Software Engineering Intern", "Foster City, CA", "outside_europe"),
        ("Software Engineering Intern", "Hybrid - New York, NY", "outside_europe"),
        ("Brand Marketing Intern, France", "Paris", "not_stem"),
        ("Sales Engineering Intern", "London", "in_scope"),
        ("Data & People Analytics Intern", "Paris", "in_scope"),
    ],
)
def test_cities_and_title_based_stem_scope(title, location, code):
    assert assess_scope(title, "Python data cloud", location).code == code


def test_arbeitnow_towns_count_as_europe_without_changing_the_location():
    row = {
        "slug": "s",
        "company_name": "Acme",
        "title": "Backend Intern",
        "url": "https://www.arbeitnow.com/jobs/s",
        "location": "Greven",
    }
    client = Client({"data": [row], "links": {}})
    adapter = ArbeitnowAdapter(employer("arbeitnow", "board"), client)
    [record] = list(adapter.fetch())
    assert record.location == "Greven" and adapter.european_source
    assert assess_scope("Backend Intern", "Python", "Greven", european_source=True).accepted
    assert not assess_scope("Backend Intern", "Python", "Greven").accepted
    us = assess_scope("Backend Intern", "Python", "Austin, TX", european_source=True)
    assert us.code == "outside_europe"


def test_ashby_does_not_repeat_the_country():
    job = {
        "id": "a1",
        "title": "Data Intern",
        "location": "Paris, France",
        "address": {"postalAddress": {"addressCountry": "France"}},
        "isRemote": True,
        "jobUrl": "https://jobs.ashbyhq.com/fixture/a1",
    }
    [record] = list(AshbyAdapter(employer("ashby"), Client({"jobs": [job]})).fetch())
    assert record.location == "Paris, France, Remote"


@pytest.mark.parametrize(
    "title",
    [
        "Stage Communication – Stratégie de communication innovante (Adopt AI)",
        "Customer Service Intern (m/w/d)",
        "Praktikant:in Organisationsentwicklung, Evaluation & Beteiligung",
        "Working Student Customer Experience & Growth (m/f/d)",
        "IP & Licensing - Intern",
        "Working Student / Intern GTM AI Growth Development (f/m/d)",
        "Werkstudent: in im Einkauf / Materialbeschaffung (m/w/d)",
        "Customer Support Working Student",
    ],
)
def test_business_titles_with_a_company_ai_are_not_stem(title):
    assert assess_scope(title, "Python data cloud", "Paris").code == "not_stem"


def test_software_entwicklung_stays_stem():
    assert assess_scope("Werkstudent Softwareentwicklung", "", "Berlin, Germany").accepted


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("2026-09-09T10:50:29-04:00", "2026-09-09T14:50:29+00:00"),  # Greenhouse
        ("2026-11-05T02:20:02.702+00:00", "2026-11-05T02:20:02.702000+00:00"),  # Ashby
        ("2026-10-01T08:00:00Z", "2026-10-01T08:00:00+00:00"),  # SmartRecruiters
        (1786469891368, "2026-08-11T17:38:11.368000+00:00"),  # Lever (ms)
        (1786469891, "2026-08-11T17:38:11+00:00"),  # Arbeitnow (s)
        ("2026-10-01T08:00:00", None),  # no timezone: unknown, not guessed
        ("next week", None),
        (True, None),
        (None, None),
    ],
)
def test_source_publication_dates(value, expected):
    from opportunity_api.ingestion.sources.ats import published

    result = published(value)
    assert (result.isoformat() if result else None) == expected


def test_posted_at_is_the_source_date_not_our_first_seen_time():
    job = {
        "id": "a1",
        "title": "Data Intern",
        "location": "Berlin",
        "jobUrl": "https://jobs.ashbyhq.com/fixture/a1",
        "publishedAt": "2026-10-01T08:00:00+00:00",
    }
    future = dict(job, id="a2", publishedAt="2999-01-01T00:00:00+00:00")
    records = list(AshbyAdapter(employer("ashby"), Client({"jobs": [job, future]})).fetch())
    assert records[0].posted_at.isoformat() == "2026-10-01T08:00:00+00:00"
    assert records[1].posted_at is None  # implausible future dates stay unknown
    from opportunity_api.ingestion.normalize import normalize

    assert normalize(records[0])["posted_at"] == records[0].posted_at


def test_arbeitnow_footer_is_not_part_of_the_posting():
    from opportunity_api.ingestion.sources.ats import ARBEITNOW_FOOTER

    for footer in [
        '<p>Find <a href="https://www.arbeitnow.com">Jobs in Germany</a> on Arbeitnow</a>',
        'Find more <a href="https://www.arbeitnow.com/english-speaking-jobs">English Speaking '
        "Jobs in Germany</a> on Arbeitnow</a>",
    ]:
        assert ARBEITNOW_FOOTER.sub("", "<p>Build APIs.</p>" + footer) == "<p>Build APIs.</p>"
    assert ARBEITNOW_FOOTER.sub("", "<p>Find bugs on Arbeitnow's API.</p>") == (
        "<p>Find bugs on Arbeitnow's API.</p>"
    )


def test_arbeitnow_job_title_in_company_name_falls_back_to_the_company():
    """Launch data review: 4 Harmattan AI postings showed a job title as the company."""
    from opportunity_api.ingestion.sources.ats import arbeitnow_company

    title = "Signal Processing Engineer (RF Processing & Analytics)"
    # The feed URL slug is the job title too, so only the description names the company.
    title_slug = "https://www.arbeitnow.fr/jobs/companies/signal-processing-engineer-rf-processing-analytics/c2-optronic-system-intern-paris-135822"
    company_slug = (
        "https://www.arbeitnow.ch/jobs/companies/harmattan-ai/gnc-engineer-intern-lausanne-300382"
    )
    described = (
        "<p>About Us</p><p>Harmattan AI is a next-generation defense prime building "
        "autonomous systems.</p>"
    )
    assert arbeitnow_company(title, title_slug, described) == "Harmattan AI"
    assert arbeitnow_company(title, company_slug, described) == "Harmattan AI"
    assert arbeitnow_company(title, company_slug, "<p>No name.</p>") == "Harmattan Ai"
    assert arbeitnow_company("Harmattan Ai", company_slug, described) == "Harmattan AI"
    assert arbeitnow_company(title, title_slug, "<p>At Acme Robotics, we build.</p>") == (
        "Acme Robotics"
    )
    # Nothing better is known: keep what the feed says rather than guess.
    assert arbeitnow_company(title, title_slug, "<p>Join our team.</p>") == title
    # Normal names stay unchanged.
    for name in ["Acme GmbH", "Engineering Solutions GmbH", "N26", "Zalando SE", "Epicgames"]:
        text = described + "<p>ACME GMBH, engineering solutions gmbh, epicgames.com</p>"
        assert arbeitnow_company(name, company_slug, text) == name

    row = {
        "slug": "harmattan-1",
        "company_name": title,
        "title": "C2 Optronic System Intern",
        "description": described,
        "url": title_slug,
        "location": "Paris",
    }
    adapter = ArbeitnowAdapter(employer("arbeitnow", "board"), Client({"data": [row], "links": {}}))
    [record] = list(adapter.fetch())
    assert record.organization == "Harmattan AI"
