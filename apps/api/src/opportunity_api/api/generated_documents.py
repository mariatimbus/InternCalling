"""Tailored CVs and cover letters a student generated: saved, listed, downloaded, deleted."""

import logging
from datetime import datetime
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..ai.documents import MAX_FILE_BYTES
from ..core.errors import APIError
from ..core.storage import PrivateCVStorage
from ..documents.filename import Kind, content_disposition, document_filename
from ..models import GeneratedDocument, Opportunity, User
from ..workspace.common import lock_user
from .cv import CurrentUser, Db, Storage, get_storage
from .deps import bearer_scheme

router = APIRouter(prefix="/workspace/generated-documents", tags=["documents"])
logger = logging.getLogger(__name__)
MAX_LISTED = 100


class GeneratedDocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    kind: str
    title: str
    organization: str
    filename: str
    opportunity_id: UUID | None
    created_at: datetime
    size_bytes: int


def document_storage(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> PrivateCVStorage | None:
    """The owner's Storage for saving a generated PDF, or None when Storage is not configured.

    Saving is best effort: generating and downloading the PDF works exactly as before without it.
    """
    try:
        return get_storage(creds)
    except APIError:
        return None


DocumentStorage = Annotated[PrivateCVStorage | None, Depends(document_storage)]


def save_generated(
    db: Session,
    storage: PrivateCVStorage | None,
    user: User,
    opportunity: Opportunity,
    kind: Kind,
    pdf: bytes,
    written_by: str,
) -> UUID | None:
    """Uploads the PDF with the user's own token, then records it. Returns its id, or None.

    A failed upload records nothing; a failed insert removes the uploaded object again.
    """
    if storage is None or not pdf or len(pdf) > MAX_FILE_BYTES:
        return None
    document_id = uuid4()
    path = f"{user.id}/generated/{document_id}.pdf"
    try:
        storage.upload(path, pdf, "application/pdf")
    except APIError:
        logger.warning("Generated document not saved: storage upload failed")
        return None
    organization = opportunity.organization or ""
    title = opportunity.title or ""
    try:
        db.add(
            GeneratedDocument(
                id=document_id,
                user_id=user.id,
                opportunity_id=opportunity.id,
                kind=kind,
                title=title,
                organization=organization,
                filename=document_filename(kind, user.full_name, organization, title),
                storage_path=path,
                size_bytes=len(pdf),
                written_by=written_by,
            )
        )
        db.commit()
    except Exception:
        db.rollback()
        logger.warning("Generated document not saved: metadata insert failed")
        try:
            storage.delete(path)
        except APIError:
            pass  # A private orphan in the owner's folder; never log paths or credentials.
        return None
    return document_id


def owned(db: Session, user: User, document_id: UUID, *, lock=False) -> GeneratedDocument:
    stmt = select(GeneratedDocument).where(
        GeneratedDocument.id == document_id, GeneratedDocument.user_id == user.id
    )
    if lock:
        stmt = stmt.with_for_update()
    document = db.scalar(stmt)
    if document is None:
        raise APIError("Document not found", status_code=404, code="document_not_found")
    return document


@router.get("", response_model=list[GeneratedDocumentResponse])
def list_generated(db: Db, user: CurrentUser):
    return list(
        db.scalars(
            select(GeneratedDocument)
            .where(GeneratedDocument.user_id == user.id)
            .order_by(GeneratedDocument.created_at.desc(), GeneratedDocument.id)
            .limit(MAX_LISTED)
        )
    )


@router.get("/{document_id}/pdf")
def download_generated(document_id: UUID, db: Db, user: CurrentUser, storage: Storage):
    document = owned(db, user, document_id)
    return Response(
        storage.download(document.storage_path),
        media_type="application/pdf",
        headers={
            "Content-Disposition": content_disposition(document.filename, "attachment"),
            "Cache-Control": "private, no-store",
        },
    )


@router.delete("/{document_id}", status_code=204)
def delete_generated(document_id: UUID, db: Db, user: CurrentUser, storage: Storage):
    lock_user(db, user)
    document = owned(db, user, document_id, lock=True)
    # Storage first: if it fails the row stays, so the student can retry. A missing object is fine.
    storage.delete(document.storage_path)
    db.delete(document)
    db.commit()
    return Response(status_code=204)
