"""DELETE /api/v1/me: a student deletes their own account, files first, then every row."""

import hashlib
import json
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from opportunity_api.api import account
from opportunity_api.api.candidates import CANDIDATES
from opportunity_api.api.cv import get_storage
from opportunity_api.core.database import Base, get_db
from opportunity_api.core.errors import APIError
from opportunity_api.core.storage import LIST_PAGE, PrivateCVStorage
from opportunity_api.main import create_app
from opportunity_api.models import (
    Application,
    CVDocument,
    GeneratedDocument,
    Profile,
    SavedSearch,
    Skill,
    User,
    user_skills,
)
from tests.conftest import mint_token
from tests.test_opportunities import make_opportunity

ME = "/api/v1/me"


class FakeStorage:
    """The private bucket, shared by all users; each token only touches its owner's folder."""

    def __init__(self):
        self.files: dict[str, bytes] = {}
        self.fail = False

    def owned(self, user_id):
        return [path for path in self.files if path.startswith(f"{user_id}/")]

    def delete_owned(self, user_id):
        if self.fail:
            raise APIError("Storage unavailable", status_code=503, code="storage_unavailable")
        for path in self.owned(user_id):
            del self.files[path]


@pytest.fixture()
def db_factory():
    """Like conftest's, with SQLite foreign keys on: ON DELETE CASCADE runs as in Postgres."""
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    event.listen(engine, "connect", lambda conn, _: conn.execute("PRAGMA foreign_keys=ON"))
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    yield factory
    engine.dispose()


@pytest.fixture()
def storage():
    return FakeStorage()


@pytest.fixture()
def client(db_factory, storage) -> TestClient:
    CANDIDATES.clear()
    app = create_app()

    def override_get_db():
        with db_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_storage] = lambda: storage
    return TestClient(app)


class Student:
    def __init__(self, client, db_factory, storage, email):
        self.id = uuid.uuid4()
        self.email = email
        self.headers = {"Authorization": f"Bearer {mint_token(sub=str(self.id), email=email)}"}
        assert client.get("/api/v1/auth/me", headers=self.headers).status_code == 200
        with db_factory() as session:
            job = make_opportunity()
            skill = Skill(name=f"skill-{self.id}")
            session.add_all([job, skill])
            session.flush()
            document_id = uuid.uuid4()
            session.add_all(
                [
                    Application(user_id=self.id, opportunity_id=job.id),
                    SavedSearch(user_id=self.id, name="Python in Berlin", search="python"),
                    CVDocument(
                        id=document_id,
                        user_id=self.id,
                        storage_path=f"{self.id}/{document_id}/resume.pdf",
                        media_type="application/pdf",
                        size_bytes=4,
                        sha256=hashlib.sha256(b"%PDF").hexdigest(),
                    ),
                ]
            )
            session.execute(user_skills.insert().values(user_id=self.id, skill_id=skill.id))
            session.commit()
        storage.files[f"{self.id}/{document_id}/resume.pdf"] = b"%PDF"
        storage.files[f"{self.id}/generated/{uuid.uuid4()}.pdf"] = b"%PDF"

    def delete(self, client, confirm_email=None):
        return client.request(
            "DELETE",
            ME,
            headers=self.headers,
            json={"confirm_email": self.email if confirm_email is None else confirm_email},
        )


def rows(db_factory, user_id):
    with db_factory() as session:
        counts = {
            model.__tablename__: session.scalar(
                select(func.count()).select_from(model).where(model.user_id == user_id)
            )
            for model in (Profile, Application, SavedSearch, CVDocument)
        }
        counts["users"] = session.scalar(
            select(func.count()).select_from(User).where(User.id == user_id)
        )
        counts["user_skills"] = session.scalar(
            select(func.count()).select_from(user_skills).where(user_skills.c.user_id == user_id)
        )
        return counts


ALL = {"profiles": 1, "applications": 1, "saved_searches": 1, "cv_documents": 1, "users": 1}
ALL["user_skills"] = 1
NONE = dict.fromkeys(ALL, 0)


@pytest.fixture()
def students(client, db_factory, storage):
    ada = Student(client, db_factory, storage, "Ada@Example.com")
    bob = Student(client, db_factory, storage, "bob@example.com")
    return ada, bob


def test_a_wrong_email_is_422_and_deletes_nothing(client, db_factory, storage, students):
    ada, _ = students
    for typed in ("bob@example.com", "", "ada@example"):
        response = ada.delete(client, typed)
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "email_mismatch"
    assert rows(db_factory, ada.id) == ALL
    assert len(storage.owned(ada.id)) == 2


def test_the_body_cannot_name_another_account(client, students):
    ada, bob = students
    response = client.request(
        "DELETE", ME, headers=ada.headers, json={"confirm_email": ada.email, "user_id": str(bob.id)}
    )
    assert response.status_code == 422, "unknown fields are rejected, the id is the token's"
    assert client.request("DELETE", ME, json={"confirm_email": ada.email}).status_code == 401


def test_a_storage_failure_keeps_the_account(client, db_factory, storage, students):
    ada, _ = students
    storage.fail = True
    response = ada.delete(client)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "storage_unavailable"
    assert rows(db_factory, ada.id) == ALL
    assert len(storage.owned(ada.id)) == 2
    storage.fail = False
    assert ada.delete(client).status_code == 204, "the student can retry"


def test_a_database_failure_keeps_the_rows(client, db_factory, storage, students, monkeypatch):
    ada, _ = students

    def broken(db, user_id):
        db.execute(text("SELECT no_such_function()"))

    monkeypatch.setattr(account, "delete_account_rows", broken)
    response = ada.delete(client)
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "account_delete_failed"
    assert rows(db_factory, ada.id) == ALL


def test_success_removes_files_and_rows_and_leaves_others(client, db_factory, storage, students):
    ada, bob = students
    response = ada.delete(client, "  ada@example.COM ")  # trimmed, case-insensitive
    assert response.status_code == 204
    assert response.content == b""
    assert storage.owned(ada.id) == []
    assert rows(db_factory, ada.id) == NONE
    assert rows(db_factory, bob.id) == ALL
    assert len(storage.owned(bob.id)) == 2
    assert client.get("/api/v1/applications", headers=bob.headers).status_code == 200


def generate_document(db_factory, storage, student) -> tuple[uuid.UUID, str]:
    """A tailored CV as the Resumes page records it: a row plus {user_id}/generated/{id}.pdf."""
    document_id = uuid.uuid4()
    path = f"{student.id}/generated/{document_id}.pdf"
    with db_factory() as session:
        job = make_opportunity()
        session.add(job)
        session.flush()
        session.add(
            GeneratedDocument(
                id=document_id,
                user_id=student.id,
                opportunity_id=job.id,
                kind="resume",
                title="Data Engineering Intern",
                organization="Acme Labs",
                filename="CV - Acme Labs - Data Engineering Intern.pdf",
                storage_path=path,
                size_bytes=4,
                written_by="profile",
            )
        )
        session.commit()
    storage.files[path] = b"%PDF"
    return document_id, path


def generated_rows(db_factory, user_id) -> int:
    with db_factory() as session:
        return session.scalar(
            select(func.count())
            .select_from(GeneratedDocument)
            .where(GeneratedDocument.user_id == user_id)
        )


def test_generated_documents_are_deleted_with_the_account(
    client, db_factory, storage, students, monkeypatch
):
    ada, bob = students
    document_id, path = generate_document(db_factory, storage, ada)
    _, bob_path = generate_document(db_factory, storage, bob)
    listed = client.get("/api/v1/workspace/generated-documents", headers=ada.headers)
    assert [row["id"] for row in listed.json()] == [str(document_id)]

    # Like public.delete_own_account, refuse to touch the rows while any file of the account
    # remains: the Storage step must have removed {user_id}/generated/... too.
    real = account.delete_account_rows

    def guarded(db, user_id):
        assert storage.owned(user_id) == [], "delete_own_account would refuse: files remain"
        real(db, user_id)

    monkeypatch.setattr(account, "delete_account_rows", guarded)
    assert ada.delete(client).status_code == 204
    assert path not in storage.files
    assert storage.owned(ada.id) == []
    assert generated_rows(db_factory, ada.id) == 0, "the rows cascade with the account"
    assert rows(db_factory, ada.id) == NONE
    # Bob keeps his tailored CV, its file and everything else.
    assert bob_path in storage.files
    assert generated_rows(db_factory, bob.id) == 1
    assert rows(db_factory, bob.id) == ALL
    assert len(client.get("/api/v1/workspace/generated-documents", headers=bob.headers).json()) == 1
    # The old token never sees the deleted documents again. (In Postgres it gets 401 because
    # auth.users is gone; see test_the_old_token_never_reads_data_again for that path.)
    after = client.get("/api/v1/workspace/generated-documents", headers=ada.headers)
    assert after.status_code == 401 or after.json() == []


def test_the_real_storage_step_empties_the_generated_folder():
    generated = {f"{OWNER}/generated/{uuid.uuid4()}.pdf" for _ in range(2)}
    cv = {f"{OWNER}/{uuid.uuid4()}/resume.pdf"}
    objects = generated | cv
    storage, _ = storage_with(objects)
    assert storage.delete_owned(OWNER) == 3
    assert objects == set()
    assert storage.owned_objects(OWNER) == []


def test_the_old_token_never_reads_data_again(client, db_factory, students):
    ada, _ = students
    assert ada.delete(client).status_code == 204
    # In Supabase public.users references auth.users, which is now gone: recreating the
    # mirror row fails. SQLite has no auth schema, so a trigger stands in for that FK.
    with db_factory() as session:
        session.execute(
            text(
                "CREATE TRIGGER deleted_auth_user BEFORE INSERT ON users "
                f"WHEN NEW.id = '{ada.id.hex}' "
                "BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed'); END"
            )
        )
        session.commit()
    for method, path in (("GET", "/api/v1/auth/me"), ("GET", "/api/v1/profile")):
        assert client.request(method, path, headers=ada.headers).status_code == 401
    second = ada.delete(client)
    assert second.status_code == 401, "a second call does not crash"
    assert rows(db_factory, ada.id) == NONE


def test_postgres_calls_the_security_definer_function(monkeypatch):
    calls = []

    class Dialect:
        name = "postgresql"

    class Session:
        def get_bind(self):
            return type("Bind", (), {"dialect": Dialect})()

        def execute(self, statement, params):
            calls.append((str(statement), params))

        def commit(self):
            calls.append("commit")

    user_id = uuid.uuid4()
    account.delete_account_rows(Session(), user_id)
    assert calls == [("SELECT public.delete_own_account(:uid)", {"uid": user_id}), "commit"]


def test_email_comparison_needs_an_account_email():
    assert account.same_email(" A@B.c ", "a@b.C")
    assert not account.same_email("", "")
    assert not account.same_email("a@b.c", None)


# --- PrivateCVStorage.delete_owned against the Storage HTTP API -----------------------------

OWNER = uuid.UUID("00000000-0000-4000-8000-000000000001")


def storage_with(objects: set[str], *, refuse=frozenset(), fail_list=False):
    """A fake Storage API: list one folder level per request, delete what the token may delete."""
    requests = []

    def handler(request: httpx.Request):
        requests.append(request)
        assert request.headers["Authorization"] == "Bearer owner-token"
        body = json.loads(request.content or b"{}")
        if request.url.path.endswith("/object/list/private-cvs"):
            if fail_list:
                return httpx.Response(500)
            prefix = body["prefix"] + "/"
            level = sorted(
                {path[len(prefix) :].split("/")[0] for path in objects if path.startswith(prefix)}
            )
            page = level[body["offset"] : body["offset"] + body["limit"]]
            return httpx.Response(
                200,
                json=[
                    {"name": name, "id": "obj" if prefix + name in objects else None}
                    for name in page
                ],
            )
        if request.method == "DELETE":
            for path in body["prefixes"]:
                if path not in refuse:
                    objects.discard(path)
            return httpx.Response(200, json=[])
        return httpx.Response(404)

    client = httpx.Client(transport=httpx.MockTransport(handler))
    return (
        PrivateCVStorage(
            "https://example.supabase.co", "sb_publishable_fixture", "owner-token", client=client
        ),
        requests,
    )


def test_delete_owned_walks_folders_and_pages_then_confirms_empty():
    many = {f"{OWNER}/generated/{uuid.uuid4()}.pdf" for _ in range(LIST_PAGE + 5)}
    cvs = {f"{OWNER}/{uuid.uuid4()}/resume.pdf" for _ in range(3)}
    other = {f"00000000-0000-4000-8000-000000000002/{uuid.uuid4()}/resume.pdf"}
    objects = many | cvs | other
    storage, requests = storage_with(objects)
    assert storage.delete_owned(OWNER) == len(many) + len(cvs)
    assert objects == other, "only the owner's folder is touched"
    lists = [json.loads(r.content) for r in requests if r.url.path.endswith("/list/private-cvs")]
    assert {"prefix": f"{OWNER}/generated", "offset": LIST_PAGE} in [
        {"prefix": body["prefix"], "offset": body["offset"]} for body in lists
    ], "the second page of a large folder is read"
    deletes = [json.loads(r.content)["prefixes"] for r in requests if r.method == "DELETE"]
    assert all(len(batch) <= 100 for batch in deletes)
    assert all(path.startswith(f"{OWNER}/") for batch in deletes for path in batch)


def test_delete_owned_fails_when_anything_is_left_or_listing_fails():
    path = f"{OWNER}/{uuid.uuid4()}/resume.pdf"
    storage, _ = storage_with({path}, refuse={path})
    with pytest.raises(APIError) as error:
        storage.delete_owned(OWNER)
    assert error.value.code == "storage_unavailable"
    storage, _ = storage_with({path}, fail_list=True)
    with pytest.raises(APIError):
        storage.delete_owned(OWNER)


def test_delete_owned_rejects_unsafe_names():
    storage, _ = storage_with(set())
    storage._list = lambda folder, offset: [{"name": "../escape", "id": "x"}]
    with pytest.raises(APIError):
        storage.delete_owned(OWNER)


def test_an_empty_account_folder_is_fine():
    storage, requests = storage_with(set())
    assert storage.delete_owned(OWNER) == 0
    assert not any(r.method == "DELETE" for r in requests)
