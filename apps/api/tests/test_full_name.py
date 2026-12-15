"""The student's full name: account fallback, profile read/update and CV header proposal."""

from io import BytesIO
from uuid import uuid4

import pytest
from reportlab.pdfgen.canvas import Canvas

from opportunity_api.ai.name import header_name
from opportunity_api.api.cv import get_model, get_storage
from opportunity_api.api.deps import metadata_name
from tests.conftest import auth_headers, mint_token
from tests.test_cv_extraction import FakeStorage

PROFILE = "/api/v1/profile"
BASE = "/api/v1/workspace"


def bearer(**claims) -> dict[str, str]:
    return {"Authorization": f"Bearer {mint_token(**claims)}"}


# --- account metadata fallback (first login) ---------------------------------------------


@pytest.mark.parametrize(
    ("metadata", "expected"),
    [
        ({"full_name": "Ada Lovelace", "name": "Other"}, "Ada Lovelace"),
        ({"name": "Ada  Lovelace "}, "Ada Lovelace"),  # LinkedIn OIDC / Google
        ({"full_name": "   ", "name": "Grace Hopper"}, "Grace Hopper"),
        ({"full_name": None, "name": 42}, ""),
        ({}, ""),
        ({"name": "A" * 300}, "A" * 255),
    ],
)
def test_metadata_name_prefers_full_name_then_name(metadata, expected):
    assert metadata_name(metadata) == expected


def test_first_login_uses_oidc_name_when_full_name_is_missing(client):
    headers = bearer(email="oidc@example.invalid", user_metadata={"name": "Ana Popescu"})
    assert client.get(PROFILE, headers=headers).json()["full_name"] == "Ana Popescu"


def test_first_login_without_any_name_is_empty(client):
    headers = bearer(email="noname@example.invalid", user_metadata={})
    assert client.get(PROFILE, headers=headers).json()["full_name"] == ""


def test_saved_name_is_not_replaced_by_later_token_metadata(client):
    sub = str(uuid4())
    first = bearer(sub=sub, email="same@example.invalid", full_name="Ada Lovelace")
    assert client.get(PROFILE, headers=first).json()["full_name"] == "Ada Lovelace"
    assert client.patch(PROFILE, headers=first, json={"full_name": "Ada King"}).status_code == 200
    later = bearer(sub=sub, email="same@example.invalid", user_metadata={"name": "Someone Else"})
    assert client.get(PROFILE, headers=later).json()["full_name"] == "Ada King"


# --- profile read and update ---------------------------------------------------------------


@pytest.fixture()
def student(client):
    return auth_headers(client, "full-name@example.invalid", full_name="Ada Lovelace")


def test_profile_returns_and_patches_full_name(client, student):
    assert client.get(PROFILE, headers=student).json()["full_name"] == "Ada Lovelace"
    response = client.patch(PROFILE, headers=student, json={"full_name": "  Ana-Maria Ștefănescu "})
    assert response.status_code == 200, response.text
    assert response.json()["full_name"] == "Ana-Maria Ștefănescu"
    assert client.get(PROFILE, headers=student).json()["full_name"] == "Ana-Maria Ștefănescu"
    snapshot = client.get(BASE + "/snapshot", headers=student).json()
    assert snapshot["profile"]["full_name"] == "Ana-Maria Ștefănescu"


def test_patch_without_full_name_keeps_it_and_put_does_not_clear_it(client, student):
    client.patch(PROFILE, headers=student, json={"headline": "Student"})
    assert client.get(PROFILE, headers=student).json()["full_name"] == "Ada Lovelace"
    assert client.put(PROFILE, headers=student, json={}).status_code == 200
    assert client.get(PROFILE, headers=student).json()["full_name"] == "Ada Lovelace"


@pytest.mark.parametrize("value", ["", "   ", None])
def test_full_name_may_be_cleared(client, student, value):
    response = client.patch(PROFILE, headers=student, json={"full_name": value})
    assert response.status_code == 200, response.text
    assert response.json()["full_name"] == ""


def test_full_name_limits(client, student):
    exact = "A" * 255
    assert (
        client.patch(PROFILE, headers=student, json={"full_name": exact}).json()["full_name"]
        == exact
    )
    padded = client.patch(PROFILE, headers=student, json={"full_name": f"  {exact}  "})
    assert padded.status_code == 200 and padded.json()["full_name"] == exact
    too_long = client.patch(PROFILE, headers=student, json={"full_name": "A" * 256})
    assert too_long.status_code == 422
    assert client.patch(PROFILE, headers=student, json={"full_name": 7}).status_code == 422
    assert client.get(PROFILE, headers=student).json()["full_name"] == exact


def test_full_name_is_per_user(client, student):
    other = auth_headers(client, "someone-else@example.invalid", full_name="Grace Hopper")
    client.patch(PROFILE, headers=student, json={"full_name": "Changed Name"})
    assert client.get(PROFILE, headers=other).json()["full_name"] == "Grace Hopper"


def test_snapshot_carries_every_field_the_web_review_edits(client, student):
    """The web review guard needs each editable profile field, study year included."""
    client.patch(PROFILE, headers=student, json={"study_year": "third"})
    profile = client.get(BASE + "/snapshot", headers=student).json()["profile"]
    assert set(profile) == {
        "full_name",
        "headline",
        "bio",
        "degree_level",
        "study_year",
        "university",
        "field_of_study",
        "graduation_year",
        "location",
    }
    assert profile["full_name"] == "Ada Lovelace" and profile["study_year"] == "third"
    assert all(isinstance(value, str) for value in profile.values())


# --- onboarding (manual confirm): optional name, kept when absent ---------------------


def onboarding(client, headers, **changes):
    snapshot = client.get(BASE + "/snapshot", headers=headers).json()
    draft = {
        "full_name": "Ada Lovelace",
        "degree_level": "bachelor",
        "university": "University",
        "field_of_study": "Computer Science",
        "graduation_year": "2027",
        "location": "Berlin",
        "skills": ["Python"],
        **changes,
    }
    draft = {k: v for k, v in draft.items() if v is not ...}
    payload = {"requestId": str(uuid4()), "profileRevision": snapshot["profileRevision"]}
    return client.post(BASE + "/manual-confirm", headers=headers, json={**payload, "draft": draft})


def test_onboarding_saves_trimmed_full_name(client, student):
    response = onboarding(client, student, full_name="  Ioana Popescu ")
    assert response.status_code == 200, response.text
    assert response.json()["profile"]["full_name"] == "Ioana Popescu"
    assert client.get(PROFILE, headers=student).json()["full_name"] == "Ioana Popescu"


def test_onboarding_without_full_name_keeps_the_saved_name(client, student):
    """Clients opened before the field existed still finish onboarding during a deploy."""
    response = onboarding(client, student, full_name=...)
    assert response.status_code == 200, response.text
    assert response.json()["profile"]["full_name"] == "Ada Lovelace"
    assert response.json()["profile"]["university"] == "University", "the rest is saved"
    assert client.get(PROFILE, headers=student).json()["full_name"] == "Ada Lovelace"


@pytest.mark.parametrize("value", ["", "   ", None])
def test_onboarding_with_a_blank_full_name_keeps_the_saved_name(client, student, value):
    """Blank is treated as absent here; only PATCH /profile clears a name explicitly."""
    response = onboarding(client, student, full_name=value)
    assert response.status_code == 200, response.text
    assert response.json()["profile"]["full_name"] == "Ada Lovelace"
    assert client.get(PROFILE, headers=student).json()["full_name"] == "Ada Lovelace"


def test_onboarding_rejects_a_full_name_that_is_not_text(client, student):
    assert onboarding(client, student, full_name=7).status_code == 422
    assert client.get(PROFILE, headers=student).json()["full_name"] == "Ada Lovelace"


def test_onboarding_without_full_name_and_no_saved_name_stays_empty(client):
    headers = bearer(email="legacy-client@example.invalid", user_metadata={})
    response = onboarding(client, headers, full_name=...)
    assert response.status_code == 200, response.text
    assert response.json()["profile"]["full_name"] == ""


def test_onboarding_rejects_a_full_name_over_255_characters(client, student):
    assert onboarding(client, student, full_name="A" * 256).status_code == 422
    assert client.get(PROFILE, headers=student).json()["full_name"] == "Ada Lovelace"
    exact = onboarding(client, student, full_name=f"  {'A' * 255}  ")
    assert exact.status_code == 200 and exact.json()["profile"]["full_name"] == "A" * 255


def test_onboarding_still_requires_the_study_fields(client, student):
    assert onboarding(client, student, university="  ").status_code == 422
    assert onboarding(client, student, location=...).status_code == 422
    assert onboarding(client, student, unexpected="x").status_code == 422


# --- CV header extraction ------------------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Ada Lovelace\nada@example.invalid\nEducation", "Ada Lovelace"),
        ("Ana-Maria Ștefănescu\nStudentă la Informatică\n+40 700 000 000", "Ana-Maria Ștefănescu"),
        ("Ioana Popescu\nComputer Science Student\nCluj-Napoca", "Ioana Popescu"),
        ("Andrei Ionescu | andrei@example.invalid | +40 700 000 000", "Andrei Ionescu"),
        ("Mihai Rusu • Cluj-Napoca • linkedin.com/in/mrusu", "Mihai Rusu"),
        ("Elena Dumitrescu elena@example.invalid +40 700 000 000", "Elena Dumitrescu"),
        ("ANDREEA-IOANA MUREȘAN\nandreea@example.invalid", "Andreea-Ioana Mureșan"),
        ("Curriculum Vitae\nTudor Vlad\nEducation", "Tudor Vlad"),
        ("  Ludwig van Beethoven  \nComposer", "Ludwig van Beethoven"),
        ("Maria T. Pop, maria@example.invalid", "Maria T. Pop"),
    ],
)
def test_header_name_is_read_from_the_first_line(text, expected):
    found = header_name(text)
    assert found is not None and found["value"] == expected
    # The value is quoted from the header line it was read from.
    assert found["value"].casefold() in found["evidence"].casefold()


@pytest.mark.parametrize(
    "text",
    [
        "",
        "Education\nAda Lovelace",
        "ada@example.invalid | +40 700 000 000\nAda Lovelace",
        "Computer Science Student\nAda Lovelace",
        "Fixture University\nComputer Science",
        "Madonna\nSinger",
        "Software Engineer Intern",
        "Cluj-Napoca, Romania",
        "ada lovelace\nada@example.invalid",
        "Ada Lovelace 2027 Graduate",
        "Work Experience at Example Labs Since 2023 Onwards",
        "Summary",
    ],
)
def test_header_name_returns_nothing_when_unsure(text):
    assert header_name(text) is None


# --- CV review proposes the name; only confirmation saves it -------------------------------


def named_pdf() -> bytes:
    buffer = BytesIO()
    canvas = Canvas(buffer)
    lines = [
        "Ada Lovelace | ada@example.invalid",
        "Fixture University",
        "Bachelor in Computer Science, 2027",
        "Python",
        "Berlin",
    ]
    for index, text in enumerate(lines):
        canvas.drawString(60, 780 - index * 20, text)
    canvas.save()
    return buffer.getvalue()


def upload(client, headers):
    storage = FakeStorage()
    client.app.dependency_overrides[get_storage] = lambda: storage
    client.app.dependency_overrides[get_model] = lambda: None  # rules only
    response = client.post(
        BASE + "/resume",
        headers={**headers, "Idempotency-Key": str(uuid4()), "Content-Type": "application/pdf"},
        content=named_pdf(),
    )
    assert response.status_code == 201, response.text
    doc = response.json()
    return {"id": doc["id"], "revision": doc["revision"]}


def review(client, headers, source):
    job = client.post(
        BASE + "/resume/review/start",
        headers={**headers, "Idempotency-Key": str(uuid4())},
        json={"source": source},
    )
    assert job.status_code == 200, job.text
    result = client.get(BASE + f"/resume/review/{job.json()['id']}/result", headers=headers).json()
    return job.json()["id"], result


def confirm(client, headers, source, job_id, result, profile):
    payload = {
        "requestId": str(uuid4()),
        "jobId": job_id,
        "source": source,
        "profileRevision": result["snapshot"]["profileRevision"],
        "profile": profile,
        "skills": {"add": []},
        "collections": [],
    }
    return client.post(BASE + "/resume/review/confirm", headers=headers, json=payload)


def test_review_proposes_the_cv_name_without_saving_it(client, student):
    job_id, result = review(client, student, upload(client, student))
    assert result["proposed"]["profile"]["full_name"] == "Ada Lovelace"
    assert result["snapshot"]["profile"]["full_name"] == "Ada Lovelace"
    client.patch(PROFILE, headers=student, json={"full_name": "Ada King"})
    # Proposing never writes: the saved name stays until the student confirms.
    assert client.get(PROFILE, headers=student).json()["full_name"] == "Ada King"


def test_confirmed_review_saves_the_name_and_declined_keeps_the_saved_one(client):
    headers = auth_headers(client, "reimport@example.invalid", full_name="Saved Name")
    source = upload(client, headers)
    job_id, result = review(client, headers, source)
    kept = confirm(client, headers, source, job_id, result, {"university": "Fixture University"})
    assert kept.status_code == 200, kept.text
    assert client.get(PROFILE, headers=headers).json()["full_name"] == "Saved Name"

    job_id, result = review(client, headers, source)
    accepted = confirm(client, headers, source, job_id, result, {"full_name": "Ada Lovelace"})
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["snapshot"]["profile"]["full_name"] == "Ada Lovelace"
    assert client.get(PROFILE, headers=headers).json()["full_name"] == "Ada Lovelace"
