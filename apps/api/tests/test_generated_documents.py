"""Generated tailored documents: saved privately per owner, listed, downloaded again and deleted."""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import select

from opportunity_api.api import generated_documents
from opportunity_api.api.cv import get_storage
from opportunity_api.api.generated_documents import document_storage
from opportunity_api.core.errors import APIError
from opportunity_api.core.storage import PrivateCVStorage
from opportunity_api.documents import content, latex
from opportunity_api.documents.filename import content_disposition, document_filename
from opportunity_api.models import GeneratedDocument, User
from tests.conftest import auth_headers
from tests.test_opportunities import make_opportunity, seed

BASE = "/api/v1/workspace"
LIST = f"{BASE}/generated-documents"
PDF = b"%PDF-1.7 synthetic tailored document"
CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "document_filenames.json").read_text(encoding="utf-8")
)


class FakeStorage:
    def __init__(self):
        self.files = {}
        self.calls = []
        self.fail = set()

    def _check(self, action):
        if action in self.fail:
            raise APIError("Storage unavailable", status_code=503, code="storage_unavailable")

    def upload(self, path, data, media_type):
        self._check("upload")
        assert media_type == "application/pdf"
        self.files[path] = data
        self.calls.append(("upload", path))

    def download(self, path):
        self._check("download")
        self.calls.append(("download", path))
        return self.files[path]

    def delete(self, path):
        self._check("delete")
        self.calls.append(("delete", path))
        self.files.pop(path, None)


@pytest.fixture()
def storage(client):
    fake = FakeStorage()
    client.app.dependency_overrides[get_storage] = lambda: fake
    client.app.dependency_overrides[document_storage] = lambda: fake
    return fake


@pytest.fixture()
def job(db_factory, monkeypatch):
    monkeypatch.setattr(content, "_writer", lambda: None)
    monkeypatch.setattr(latex, "compile_pdf", lambda source: PDF)
    opportunity = make_opportunity(title="Data Intern", organization="Acme Labs")
    seed(db_factory, opportunity)
    return opportunity


def generate(client, headers, job_id, kind="resume"):
    return client.post(f"{BASE}/documents/{job_id}/{kind}", headers=headers, json={})


def user_id(db_factory, email):
    with db_factory() as session:
        return session.scalar(select(User.id).where(User.email == email))


@pytest.mark.parametrize("case", CASES, ids=[case["filename"][:40] for case in CASES])
def test_the_filename_rule_matches_the_web_helper(case):
    given = case["input"]
    name = document_filename(given["kind"], given["fullName"], given["company"], given["title"])
    assert name == case["filename"]
    assert len(name) <= 120
    assert content_disposition(name, "attachment") == case["disposition"]


def test_generating_saves_a_private_copy_and_keeps_the_response(client, db_factory, storage, job):
    headers = auth_headers(client, "owner@example.invalid", full_name="Ada Lovelace")
    response = generate(client, headers, job.id)
    assert response.status_code == 200, response.text
    assert response.content == PDF
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["content-disposition"] == 'attachment; filename="resume.pdf"'
    assert response.headers["cache-control"] == "private, no-store"
    assert response.headers["x-written-by"] == "profile"
    document_id = response.headers["x-document-id"]
    owner = user_id(db_factory, "owner@example.invalid")
    path = f"{owner}/generated/{document_id}.pdf"
    assert storage.files == {path: PDF}

    letter = generate(client, headers, job.id, "cover-letter")
    assert letter.status_code == 200 and letter.headers["x-document-id"] != document_id

    listed = client.get(LIST, headers=headers)
    assert listed.status_code == 200
    rows = listed.json()
    assert [row["kind"] for row in rows] == ["cover-letter", "resume"], "newest first"
    assert rows[1] == {
        "id": document_id,
        "kind": "resume",
        "title": "Data Intern",
        "organization": "Acme Labs",
        "filename": "CV - Ada Lovelace - Acme Labs - Data Intern.pdf",
        "opportunity_id": str(job.id),
        "created_at": rows[1]["created_at"],
        "size_bytes": len(PDF),
    }
    assert rows[0]["filename"] == "Cover letter - Ada Lovelace - Acme Labs - Data Intern.pdf"
    with db_factory() as session:
        saved = session.get(GeneratedDocument, generated_documents.UUID(document_id))
        assert saved.storage_path == path and saved.written_by == "profile"


def test_owner_downloads_and_deletes_another_user_gets_404(client, storage, job):
    owner = auth_headers(client, "owner@example.invalid", full_name="Ștefan Pătrașcu")
    other = auth_headers(client, "other@example.invalid")
    document_id = generate(client, owner, job.id).headers["x-document-id"]
    url = f"{LIST}/{document_id}"

    pdf = client.get(f"{url}/pdf", headers=owner)
    assert pdf.status_code == 200 and pdf.content == PDF
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.headers["cache-control"] == "private, no-store"
    assert pdf.headers["content-disposition"] == content_disposition(
        "CV - Ștefan Pătrașcu - Acme Labs - Data Intern.pdf", "attachment"
    )
    assert pdf.headers["content-disposition"].startswith(
        'attachment; filename="CV - Stefan Patrascu'
    )

    assert client.get(LIST, headers=other).json() == []
    for response in (client.get(f"{url}/pdf", headers=other), client.delete(url, headers=other)):
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "document_not_found"
    assert len(storage.files) == 1, "another user's delete removes nothing"
    assert client.get(f"{LIST}/{uuid4()}/pdf", headers=owner).status_code == 404

    assert client.delete(url, headers=owner).status_code == 204
    assert storage.files == {}
    assert client.get(LIST, headers=owner).json() == []
    assert client.delete(url, headers=owner).status_code == 404, "deleting twice is safe"
    assert client.get(f"{url}/pdf", headers=owner).status_code == 404


def test_endpoints_need_a_user(client, storage):
    document_id = uuid4()
    assert client.get(LIST).status_code == 401
    assert client.get(f"{LIST}/{document_id}/pdf").status_code == 401
    assert client.delete(f"{LIST}/{document_id}").status_code == 401


def test_a_failed_storage_delete_keeps_the_row_to_retry(client, storage, job):
    headers = auth_headers(client, "owner@example.invalid")
    document_id = generate(client, headers, job.id).headers["x-document-id"]
    storage.fail.add("delete")
    assert client.delete(f"{LIST}/{document_id}", headers=headers).status_code == 503
    assert [row["id"] for row in client.get(LIST, headers=headers).json()] == [document_id]
    storage.fail.clear()
    assert client.delete(f"{LIST}/{document_id}", headers=headers).status_code == 204


def test_a_failed_upload_saves_nothing_but_still_returns_the_pdf(client, storage, job):
    headers = auth_headers(client, "owner@example.invalid")
    storage.fail.add("upload")
    response = generate(client, headers, job.id)
    assert response.status_code == 200 and response.content == PDF
    assert "x-document-id" not in response.headers
    assert client.get(LIST, headers=headers).json() == []
    assert storage.files == {}


def test_a_failed_insert_removes_the_uploaded_object(client, storage, job, monkeypatch):
    headers = auth_headers(client, "owner@example.invalid")
    # filename is NOT NULL: the insert fails after the upload succeeded.
    monkeypatch.setattr(generated_documents, "document_filename", lambda *args: None)
    response = generate(client, headers, job.id)
    assert response.status_code == 200 and response.content == PDF
    assert "x-document-id" not in response.headers
    assert [call[0] for call in storage.calls] == ["upload", "delete"]
    assert storage.files == {}
    assert client.get(LIST, headers=headers).json() == []


def test_compile_errors_are_unchanged_and_save_nothing(client, storage, job, monkeypatch):
    headers = auth_headers(client, "owner@example.invalid")

    def unavailable(source):
        raise APIError("PDF renderer unavailable", status_code=503, code="pdf_renderer_unavailable")

    monkeypatch.setattr(latex, "compile_pdf", unavailable)
    response = generate(client, headers, job.id)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "pdf_renderer_unavailable"
    assert storage.calls == []
    assert client.get(LIST, headers=headers).json() == []


def test_without_storage_the_pdf_is_returned_unsaved(client, job):
    client.app.dependency_overrides[document_storage] = lambda: None
    headers = auth_headers(client, "owner@example.invalid")
    response = generate(client, headers, job.id)
    assert response.status_code == 200 and response.content == PDF
    assert "x-document-id" not in response.headers


def test_unconfigured_storage_is_treated_as_absent(monkeypatch):
    def unconfigured(creds):
        raise APIError("CV storage is not configured", status_code=503, code="storage_unavailable")

    monkeypatch.setattr(generated_documents, "get_storage", unconfigured)
    assert document_storage(None) is None


def test_the_list_is_newest_first_and_capped_at_100(client, db_factory, storage):
    headers = auth_headers(client, "owner@example.invalid")
    assert client.get(LIST, headers=headers).json() == []
    owner = user_id(db_factory, "owner@example.invalid")
    start = datetime(2026, 1, 1, tzinfo=UTC)
    with db_factory() as session:
        for n in range(101):
            document_id = uuid4()
            session.add(
                GeneratedDocument(
                    id=document_id,
                    user_id=owner,
                    kind="resume",
                    title=f"Job {n}",
                    filename=f"CV - Job {n}.pdf",
                    storage_path=f"{owner}/generated/{document_id}.pdf",
                    size_bytes=10,
                    created_at=start + timedelta(minutes=n),
                )
            )
        session.commit()
    rows = client.get(LIST, headers=headers).json()
    assert len(rows) == 100
    assert rows[0]["title"] == "Job 100" and rows[-1]["title"] == "Job 1"


def test_storage_accepts_only_server_generated_paths():
    storage = PrivateCVStorage("https://example.supabase.co", "sb_publishable_fixture", "token")
    owner, document = uuid4(), uuid4()
    assert storage._path(f"{owner}/generated/{document}.pdf")
    assert storage._path(f"{owner}/{document}/resume.pdf")
    for bad in (
        f"{owner}/generated/{document}.docx",
        f"{owner}/generated/../{document}.pdf",
        f"generated/{document}.pdf",
        f"{owner}/other/{document}.pdf",
    ):
        with pytest.raises(ValueError):
            storage._path(bad)
