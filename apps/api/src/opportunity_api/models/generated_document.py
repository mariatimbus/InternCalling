"""Tailored CVs and cover letters a student generated for a job; PDFs live in private Storage."""

import uuid
from datetime import datetime

import sqlalchemy as sa
from sqlalchemy import orm

from ..core.database import Base
from .user import utcnow


class GeneratedDocument(Base):
    __tablename__ = "generated_documents"
    __table_args__ = (
        sa.CheckConstraint("kind IN ('resume', 'cover-letter')", name="generated_documents_kind"),
        sa.CheckConstraint(
            "written_by IS NULL OR written_by IN ('model', 'profile')",
            name="generated_documents_written_by",
        ),
        sa.Index("ix_generated_documents_user_created", "user_id", sa.text("created_at DESC")),
    )
    id: orm.Mapped[uuid.UUID] = orm.mapped_column(sa.Uuid, primary_key=True, default=uuid.uuid4)
    user_id: orm.Mapped[uuid.UUID] = orm.mapped_column(
        sa.Uuid, sa.ForeignKey("users.id", ondelete="CASCADE")
    )
    opportunity_id: orm.Mapped[uuid.UUID | None] = orm.mapped_column(
        sa.Uuid, sa.ForeignKey("opportunities.id", ondelete="SET NULL"), nullable=True
    )
    kind: orm.Mapped[str] = orm.mapped_column(sa.Text)
    # Snapshots: the document keeps its job's name even after the posting is removed.
    title: orm.Mapped[str] = orm.mapped_column(sa.Text)
    organization: orm.Mapped[str] = orm.mapped_column(sa.Text, default="", server_default="")
    filename: orm.Mapped[str] = orm.mapped_column(sa.Text)
    storage_path: orm.Mapped[str] = orm.mapped_column(sa.Text, unique=True)
    size_bytes: orm.Mapped[int] = orm.mapped_column(sa.Integer)
    written_by: orm.Mapped[str | None] = orm.mapped_column(sa.Text, nullable=True)
    created_at: orm.Mapped[datetime] = orm.mapped_column(
        sa.DateTime(timezone=True), default=utcnow, server_default=sa.func.now()
    )
