"""Phone, LinkedIn, GitHub and website on the profile, for the autofill extension (Dec 2026).

The values are validated and stored in one form, so the extension and the web app can
use them as they are; links are https only, so a stored link is never javascript:.
"""

import pytest

from tests.conftest import auth_headers

URL = "/api/v1/profile"
FIELDS = ("phone", "linkedin_url", "github_url", "website_url")


def test_new_profiles_have_no_contact_details(client):
    profile = client.get(URL, headers=auth_headers(client, "new@example.invalid")).json()
    assert {field: profile[field] for field in FIELDS} == dict.fromkeys(FIELDS)


def test_contact_details_are_normalized_and_private(client):
    owner = auth_headers(client, "owner@example.invalid")
    other = auth_headers(client, "other@example.invalid")
    response = client.patch(
        URL,
        headers=owner,
        json={
            "phone": "  +40 (700)   000-000 ",
            "linkedin_url": "www.linkedin.com/in/ana-pop-example?trk=public_profile",
            "github_url": "ana-pop-example",
            "website_url": "ana-pop.example.com/portfolio",
        },
    )
    assert response.status_code == 200, response.text
    expected = {
        "phone": "+40 (700) 000-000",
        "linkedin_url": "https://www.linkedin.com/in/ana-pop-example",
        "github_url": "https://github.com/ana-pop-example",
        "website_url": "https://ana-pop.example.com/portfolio",
    }
    saved = client.get(URL, headers=owner).json()
    assert {field: saved[field] for field in FIELDS} == expected
    theirs = client.get(URL, headers=other).json()
    assert {field: theirs[field] for field in FIELDS} == dict.fromkeys(FIELDS)


@pytest.mark.parametrize(
    ("field", "typed", "stored"),
    [
        ("phone", "0700 000 000", "0700 000 000"),
        ("phone", "+49.30.123456", "+49.30.123456"),
        ("linkedin_url", "https://ro.linkedin.com/in/ana/", "https://ro.linkedin.com/in/ana/"),
        ("linkedin_url", "linkedin.com/in/ana#about", "https://linkedin.com/in/ana"),
        ("github_url", "github.com/ana-pop", "https://github.com/ana-pop"),
        ("github_url", "https://www.github.com/ana-pop/", "https://github.com/ana-pop"),
        ("website_url", "https://ana.dev", "https://ana.dev"),
        ("website_url", "ana.dev/cv?lang=en", "https://ana.dev/cv?lang=en"),
    ],
)
def test_accepted_spellings(client, field, typed, stored):
    headers = auth_headers(client, "spell@example.invalid")
    response = client.patch(URL, headers=headers, json={field: typed})
    assert response.status_code == 200, response.text
    assert response.json()[field] == stored


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("phone", "call me"),
        ("phone", "12345"),  # too short
        ("phone", "+1 234 567 890 123 456"),  # more than 15 digits
        ("linkedin_url", "javascript:alert(1)"),
        ("linkedin_url", "https://evil.example.com/linkedin.com/in/ana"),
        ("linkedin_url", "https://www.linkedin.com/"),
        ("github_url", "github.com/ana-pop/a-repository"),
        ("github_url", "https://gitlab.com/ana-pop"),
        ("github_url", "-ana"),
        ("website_url", "http://ana.dev"),
        ("website_url", "javascript:alert(1)"),
        ("website_url", "https://user:secret@ana.dev"),
        ("website_url", "localhost"),
        ("website_url", "https://ana.dev/" + "x" * 300),
    ],
)
def test_rejected_values(client, field, value):
    headers = auth_headers(client, "reject@example.invalid")
    response = client.patch(URL, headers=headers, json={field: value})
    assert response.status_code == 422, (field, value)
    assert client.get(URL, headers=headers).json()[field] is None


# The column is varchar(255): the check is on the stored link, after https:// is added.
@pytest.mark.parametrize(
    ("field", "prefix"),
    [
        ("website_url", "example.com/"),
        ("website_url", "https://example.com/"),
        ("linkedin_url", "linkedin.com/in/"),
        ("linkedin_url", "https://www.linkedin.com/in/"),
    ],
)
def test_links_are_bounded_after_normalization(client, field, prefix):
    headers = auth_headers(client, "bound@example.invalid")
    scheme = "" if prefix.startswith("https://") else "https://"
    fits = prefix + "a" * (255 - len(scheme + prefix))
    response = client.patch(URL, headers=headers, json={field: fits})
    assert response.status_code == 200, response.text
    assert len(response.json()[field]) == 255
    too_long = fits + "a"
    response = client.patch(URL, headers=headers, json={field: too_long})
    assert response.status_code == 422, (field, len(too_long))
    assert client.get(URL, headers=headers).json()[field] == scheme + fits


def test_empty_clears_and_patch_keeps_unsent_fields(client):
    headers = auth_headers(client, "clear@example.invalid")
    client.patch(URL, headers=headers, json={"phone": "0700 000 000", "github_url": "ana"})
    after = client.patch(URL, headers=headers, json={"phone": "  "}).json()
    assert after["phone"] is None
    assert after["github_url"] == "https://github.com/ana"  # not sent, so kept
    cleared = client.patch(URL, headers=headers, json={"github_url": None}).json()
    assert cleared["github_url"] is None


def test_put_replaces_contact_details_like_every_other_field(client):
    headers = auth_headers(client, "put@example.invalid")
    client.patch(URL, headers=headers, json={"phone": "0700 000 000", "github_url": "ana"})
    replaced = client.put(URL, headers=headers, json={"github_url": "github.com/bob"}).json()
    assert replaced["github_url"] == "https://github.com/bob"
    assert replaced["phone"] is None  # PUT clears omitted fields
