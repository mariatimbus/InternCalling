"""DELETE /api/v1/me: a signed-in student permanently deletes their own account.

The account is always the verified token's subject, never an id from the request. Order:
1. the private Storage folder {user_id}/ (CVs and generated documents), with the user's own token
   while it is still valid; any failure stops here and the account is kept, for a retry;
2. one transaction calling public.delete_own_account(uid), which deletes the Supabase Auth user;
   ON DELETE CASCADE then removes public.users and every row that belongs to it.
"""

import logging
from uuid import UUID

from fastapi import APIRouter, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from ..core.errors import APIError
from ..models import User
from .cv import CurrentUser, Db, Storage

router = APIRouter(tags=["auth"])
logger = logging.getLogger(__name__)


class DeleteAccount(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm_email: str = Field(max_length=320)


def same_email(typed: str, email: str | None) -> bool:
    expected = (email or "").strip().casefold()
    return bool(expected) and typed.strip().casefold() == expected


def delete_account_rows(db: Session, user_id: UUID) -> None:
    """One transaction: deletes the Auth user and, by cascade, everything below it."""
    if db.get_bind().dialect.name == "postgresql":
        # SECURITY DEFINER function (migration 20261216140000): only the API's role may run it.
        db.execute(text("SELECT public.delete_own_account(:uid)"), {"uid": user_id})
    else:
        # Local SQLite (tests, E2E) has no Supabase Auth: delete the mirror row; FKs cascade.
        db.execute(delete(User).where(User.id == user_id))
    db.commit()


@router.delete("/me", status_code=204)
def delete_me(payload: DeleteAccount, db: Db, user: CurrentUser, storage: Storage) -> Response:
    if not same_email(payload.confirm_email, user.email):
        raise APIError("Type your account email to confirm", status_code=422, code="email_mismatch")
    user_id = user.id
    storage.delete_owned(user_id)  # raises 503 storage_unavailable and keeps the account
    try:
        delete_account_rows(db, user_id)
    except SQLAlchemyError as exc:
        db.rollback()
        logger.warning("Account deletion failed in the database")  # no ids or personal data
        raise APIError(
            "Your account could not be deleted; try again",
            status_code=503,
            code="account_delete_failed",
        ) from exc
    return Response(status_code=204)
