"""Private CV Storage requests retain the caller's identity and enforce owner RLS."""

import json
import re
from urllib.parse import urlsplit
from uuid import UUID

import httpx
import jwt

from opportunity_api.ai.documents import MAX_FILE_BYTES
from opportunity_api.core.errors import APIError

BUCKET = "private-cvs"
LIST_PAGE = 100  # objects per Storage list request
DELETE_BATCH = 100  # objects per Storage delete request
MAX_OWNED_OBJECTS = (
    5000  # an account holds a few CVs and generated PDFs; more means something is wrong
)
MAX_FOLDER_DEPTH = 4
_NAME = re.compile(r"[^/\x00-\x1f]{1,255}")


def _unavailable(message="CV storage request failed; try again"):
    return APIError(message, status_code=503, code="storage_unavailable")


class PrivateCVStorage:
    def __init__(self, project_url: str, public_key: str, token: str, *, client=None):
        url = urlsplit(project_url)
        safe_key = public_key.startswith("sb_publishable_")
        if not safe_key and public_key.count(".") == 2:
            try:
                safe_key = (
                    jwt.decode(public_key, options={"verify_signature": False}).get("role")
                    == "anon"
                )
            except jwt.PyJWTError:
                safe_key = False
        if (
            not safe_key
            or not token
            or url.scheme not in {"http", "https"}
            or not url.hostname
            or url.username
            or url.password
            or url.path not in {"", "/"}
            or url.query
            or url.fragment
        ):
            raise APIError(
                "CV storage is not configured", status_code=503, code="storage_unavailable"
            )
        if url.scheme == "http" and url.hostname not in {"localhost", "127.0.0.1", "::1"}:
            raise APIError("CV storage requires HTTPS", status_code=503, code="storage_unavailable")
        self.base = project_url.rstrip("/") + "/storage/v1"
        self.headers = {"apikey": public_key, "Authorization": f"Bearer {token}"}
        self.client = client

    def _path(self, path: str) -> str:
        # An uploaded CV, or a generated document: {user}/generated/{document}.pdf.
        if not re.fullmatch(
            r"[0-9a-f-]{36}/(?:[0-9a-f-]{36}/resume\.(pdf|docx)|generated/[0-9a-f-]{36}\.pdf)", path
        ):
            raise ValueError("Invalid server-generated storage path")
        return path

    def _request(self, method, suffix, **kwargs):
        headers = {**self.headers, **kwargs.pop("headers", {})}
        try:
            if self.client is not None:
                response = self.client.request(
                    method, self.base + suffix, headers=headers, **kwargs
                )
                if method == "DELETE" and response.status_code == 404:
                    return b""
                response.raise_for_status()
                if len(response.content) > MAX_FILE_BYTES:
                    raise ValueError("Storage object is too large")
                return response.content
            with httpx.Client(timeout=20, follow_redirects=False, trust_env=False) as client:
                with client.stream(
                    method, self.base + suffix, headers=headers, **kwargs
                ) as response:
                    if method == "DELETE" and response.status_code == 404:
                        return b""
                    response.raise_for_status()
                    data = bytearray()
                    for chunk in response.iter_bytes():
                        data.extend(chunk)
                        if len(data) > MAX_FILE_BYTES:
                            raise ValueError("Storage object is too large")
                    return bytes(data)
        except (httpx.HTTPError, ValueError) as exc:
            raise APIError(
                "CV storage request failed; try again", status_code=503, code="storage_unavailable"
            ) from exc

    def upload(self, path: str, data: bytes, media_type: str):
        self._request(
            "POST",
            f"/object/{BUCKET}/{self._path(path)}",
            content=data,
            headers={"Content-Type": media_type, "x-upsert": "false"},
        )

    def download(self, path: str) -> bytes:
        return self._request("GET", f"/object/authenticated/{BUCKET}/{self._path(path)}")

    def delete(self, path: str):
        self._request("DELETE", f"/object/{BUCKET}", json={"prefixes": [self._path(path)]})

    def _list(self, folder: str, offset: int) -> list[dict]:
        body = self._request(
            "POST",
            f"/object/list/{BUCKET}",
            json={
                "prefix": folder,
                "limit": LIST_PAGE,
                "offset": offset,
                "sortBy": {"column": "name", "order": "asc"},
            },
        )
        try:
            page = json.loads(body)
        except ValueError as exc:
            raise _unavailable() from exc
        if not isinstance(page, list) or not all(isinstance(item, dict) for item in page):
            raise _unavailable()
        return page

    def owned_objects(self, user_id: UUID) -> list[str]:
        """Every object under {user_id}/ (uploaded CVs, generated documents), read page by page.

        Storage lists one folder level at a time: entries without an id are folders to open.
        The owner-folder RLS policy means the user's token can only ever see their own folder.
        """
        root = str(UUID(str(user_id)))
        files: list[str] = []
        folders = [root]
        while folders:
            folder = folders.pop()
            if folder.count("/") >= MAX_FOLDER_DEPTH:
                raise _unavailable()
            offset = 0
            while True:
                page = self._list(folder, offset)
                for item in page:
                    name = item.get("name")
                    if (
                        not isinstance(name, str)
                        or not _NAME.fullmatch(name)
                        or name in {".", ".."}
                    ):
                        raise _unavailable()
                    (files if item.get("id") else folders).append(f"{folder}/{name}")
                if len(files) > MAX_OWNED_OBJECTS:
                    raise _unavailable()
                if len(page) < LIST_PAGE:
                    break
                offset += LIST_PAGE
        return files

    def delete_owned(self, user_id: UUID) -> int:
        """Deletes every object under {user_id}/ and checks that none is left. Returns the count.

        Any failed request raises before the account is touched, so the student can retry.
        """
        root = str(UUID(str(user_id))) + "/"
        paths = self.owned_objects(user_id)
        if any(not path.startswith(root) for path in paths):
            raise _unavailable()
        for start in range(0, len(paths), DELETE_BATCH):
            self._request(
                "DELETE",
                f"/object/{BUCKET}",
                json={"prefixes": paths[start : start + DELETE_BATCH]},
            )
        # Storage skips objects RLS hides instead of failing, so confirm the folder is empty.
        if self.owned_objects(user_id):
            raise _unavailable("Some private files could not be deleted; try again")
        return len(paths)
