"""Server-only map of every external identity that published an opportunity."""

import uuid
from datetime import datetime

import sqlalchemy as sa
from sqlalchemy import orm

from ..core.database import Base
from .user import utcnow


class OpportunitySourceAlias(Base):
    """One (source, source_id) pair pointing at an opportunity.

    ``opportunities.source`` stays the owning source. Aliases also keep the other
    feeds that published the same posting, so ownership can move to the official
    source without losing a key. ``verified_at`` is set only after the employer's
    own page was fetched and checked; it is never inferred.
    """

    __tablename__ = "opportunity_source_aliases"

    source: orm.Mapped[str] = orm.mapped_column(sa.String(100), primary_key=True)
    source_id: orm.Mapped[str] = orm.mapped_column(sa.String(255), primary_key=True)
    opportunity_id: orm.Mapped[uuid.UUID] = orm.mapped_column(
        sa.Uuid, sa.ForeignKey("opportunities.id", ondelete="RESTRICT"), index=True
    )
    source_url: orm.Mapped[str | None] = orm.mapped_column(sa.String(512), nullable=True)
    first_seen_at: orm.Mapped[datetime] = orm.mapped_column(
        sa.DateTime(timezone=True), default=utcnow, server_default=sa.func.now()
    )
    last_seen_at: orm.Mapped[datetime | None] = orm.mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
    verified_at: orm.Mapped[datetime | None] = orm.mapped_column(
        sa.DateTime(timezone=True), nullable=True
    )
