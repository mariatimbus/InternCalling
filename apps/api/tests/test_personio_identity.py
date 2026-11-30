"""Personio identity rule and language-only canonical links, on synthetic pages.

The pages copy only Personio's technical structure (a PropertyValue identifier
"<position id>-<account id>" and a canonical link with ?language=...). No posting
text is reproduced.
"""

import json

import pytest
from pydantic import ValidationError

from opportunity_api.ingestion.sources.careers import CareerPageAdapter
from opportunity_api.ingestion.sources.employers import CareerEmployer
from opportunity_api.ingestion.sources.url_verification import (
    CareerPageFetcher,
    CareerURLPolicy,
    FixtureResponse,
    FixtureTransport,
    URLVerificationError,
)

HOST = "acme.jobs.personio.de"
ACCOUNT = "123456"
JOB = "4001234"
URL = f"https://{HOST}/job/{JOB}"
EMPLOYER = "Acme Robotics"


@pytest.fixture(autouse=True)
def block_network(monkeypatch):
    def forbidden(*_args, **_kwargs):
        pytest.fail("identity tests must run without network access")

    monkeypatch.setattr("socket.getaddrinfo", forbidden)
    monkeypatch.setattr("socket.create_connection", forbidden)


def page(
    *, identifier=f"{JOB}-{ACCOUNT}", canonical=f"{URL}?language=en", employer=EMPLOYER, **extra
):
    posting = {
        "@context": "https://schema.org",
        "@type": "JobPosting",
        "title": "Robot Software Intern (m/f/d)",
        "description": "<p>Synthetic structure only.</p>",
        "hiringOrganization": {"@type": "Organization", "name": employer},
        "jobLocation": {"address": {"addressLocality": "Berlin", "addressCountry": "Germany"}},
        **extra,
    }
    if identifier is not None:
        posting["identifier"] = {"@type": "PropertyValue", "name": employer, "value": identifier}
    link = f'<link rel="canonical" href="{canonical}"/>' if canonical is not None else ""
    script = f'<script type="application/ld+json">{json.dumps(posting)}</script>'
    return f"<html><head>{link}{script}</head></html>"


def read(html, *, url=URL, account=ACCOUNT, prefix="/job/"):
    transport = FixtureTransport(
        {HOST: "93.184.216.34"},
        {f"https://{HOST}/robots.txt": FixtureResponse(b""), url: FixtureResponse(html.encode())},
    )
    fetcher = CareerPageFetcher(CareerURLPolicy(HOST, "/", prefix), transport)
    adapter = CareerPageAdapter("acme", EMPLOYER, fetcher, personio_account_id=account)
    return adapter.read_posting(url)


def test_valid_personio_identity_keeps_the_original_identifier():
    record = read(page())
    assert (record.source_id, record.source_url) == (JOB, URL)
    assert record.official_identifier == f"{JOB}-{ACCOUNT}"


@pytest.mark.parametrize(
    "canonical",
    [URL, f"{URL}?language=en", f"{URL}?lang=de", f"{URL}?locale=en-GB", f"{URL}?language=de_AT"],
)
def test_one_language_selector_is_ignored_when_comparing_identities(canonical):
    assert read(page(canonical=canonical)).source_id == JOB


@pytest.mark.parametrize(
    "identifier",
    [
        f"{JOB}-999999",  # another account
        f"{JOB}-{ACCOUNT}-1",
        f"{JOB}{ACCOUNT}",
        f"{ACCOUNT}-{JOB}",
        f"{JOB}-",
        "",
    ],
)
def test_conflicting_identifiers_are_rejected(identifier):
    with pytest.raises(ValueError, match="identity"):
        read(page(identifier=identifier))


@pytest.mark.parametrize(
    "changes",
    [
        {"identifier": f"4009999-{ACCOUNT}"},
        {"canonical": f"https://{HOST}/job/4009999?language=en"},
        {"url": f"https://{HOST}/job/4009999"},
    ],
)
def test_a_different_job_id_is_rejected(changes):
    with pytest.raises(ValueError):
        read(page(**changes))


def test_a_different_employer_is_rejected():
    with pytest.raises(ValueError, match="approved employer"):
        read(page(employer="Other Robotics GmbH"))


@pytest.mark.parametrize(
    "canonical",
    [
        f"https://other.jobs.personio.de/job/{JOB}?language=en",
        f"https://{HOST}.evil.example/job/{JOB}?language=en",
        f"http://{HOST}/job/{JOB}?language=en",
        f"https://{HOST}:8443/job/{JOB}?language=en",
        f"//evil.example/job/{JOB}?language=en",
        f"https://user@{HOST}/job/{JOB}?language=en",
    ],
)
def test_a_canonical_link_to_another_host_or_scheme_is_rejected(canonical):
    with pytest.raises(ValueError):
        read(page(canonical=canonical))


@pytest.mark.parametrize(
    "query",
    [
        "language=en&utm_source=search",
        "ref=1",
        "language=null",  # Personio's og:url uses this: ambiguous, never accepted
        "language=",
        "Language=en",
        "language=EN",
        "language=e%6E",
        "language=en#apply",
        "display=en",
        "",
    ],
)
def test_unexpected_or_ambiguous_query_parameters_are_rejected(query):
    with pytest.raises(ValueError):
        read(page(canonical=f"{URL}?{query}"))


@pytest.mark.parametrize("query", ["language=en&language=de", "lang=en&locale=de", "language=en&"])
def test_duplicate_query_parameters_are_rejected(query):
    with pytest.raises(ValueError):
        read(page(canonical=f"{URL}?{query}"))


@pytest.mark.parametrize(
    "canonical",
    [
        f"/job/{JOB}/../4009999?language=en",
        f"/job/{JOB}/apply?language=en",
        f"/job/{JOB}%2F?language=en",
        "?language=en",
    ],
)
def test_forged_relative_canonical_links_are_rejected(canonical):
    with pytest.raises(ValueError):
        read(page(canonical=canonical))


def test_the_personio_rule_applies_only_to_an_approved_personio_entry():
    with pytest.raises(ValueError, match="identity"):
        read(page(), account=None)  # same page, no reviewed account ID
    with pytest.raises(ValueError, match="numeric"):
        read(
            page(identifier=f"job-a-{ACCOUNT}", canonical=f"https://{HOST}/job/job-a"),
            url=f"https://{HOST}/job/job-a",
        )


def test_fetching_still_refuses_any_query():
    policy = CareerURLPolicy(HOST, "/", "/job/")
    with pytest.raises(URLVerificationError):
        policy.posting_url(f"{URL}?language=en")


def career_entry(**changes):
    values = dict(
        provider="careers",
        identifier="acme",
        name=EMPLOYER,
        hostname=HOST,
        listing_path="/",
        posting_prefix="/job/",
        personio_account_id=ACCOUNT,
        verification={
            "official_listing_url": f"https://{HOST}/",
            "reviewed_on": "2026-11-30",
            "reviewed_by": "fixture-reviewer",
        },
    )
    values.update(changes)
    return CareerEmployer.model_validate(values)


@pytest.mark.parametrize(
    "changes",
    [
        {"personio_account_id": "12ab"},
        {"personio_account_id": ""},
        {
            "hostname": "careers.example",
            "verification": {
                "official_listing_url": "https://careers.example/",
                "reviewed_on": "2026-11-30",
                "reviewed_by": "fixture-reviewer",
            },
        },
    ],
)
def test_registry_accepts_an_account_id_only_for_personio_hosts(changes):
    assert career_entry().personio_account_id == ACCOUNT
    with pytest.raises(ValidationError):
        career_entry(**changes)
