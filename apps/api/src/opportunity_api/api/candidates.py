"""The postings Jobs recommendations score, kept between requests to save database egress.

Why this exists
---------------
Every byte read from Supabase counts as egress. ``GET /opportunities/recommended``
scores every active posting against the student, and scoring reads each posting's
full description (about 90% of a row). Before this cache, each request read the
whole catalogue again (about 1 MB at 180 postings), and Jobs sends one request per
visit, per "load more" and after every save or profile edit.

The catalogue changes about once a day (the scheduled ingestion), so the request
now asks the database only for the ids and ``updated_at`` stamps of the postings
that pass the filters (a few KB), and reads the full text only for postings this
API instance has not seen yet or that changed since (a trigger stamps
``updated_at`` on every update). Ranking is unchanged: the cached values are the
same columns the request read before.

``TTL`` bounds staleness for what does not touch ``updated_at``: a posting's
skill links (only the reviewed seed writes them).
"""

from __future__ import annotations

import threading
import time
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session, load_only, selectinload

from ..models import Opportunity, OpportunityDegreeLevel
from ..schemas.matching import MatchingOpportunity

# Seconds an entry is trusted without a newer ``updated_at``.
TTL = 3600.0
# Far above the catalogue size; beyond it the cache starts again from empty.
MAX_ENTRIES = 5000
# Ids per query when loading postings this instance has not seen.
CHUNK = 500


@dataclass(frozen=True)
class Candidate:
    """What recommendations need from one posting: its filters, sort keys and matching input."""

    id: UUID
    updated_at: datetime | None
    title: str
    description: str | None
    organization: str | None
    location: str | None
    degree_level: OpportunityDegreeLevel | None
    study_year: list[int] | None
    deadline: datetime | None
    posted_at: datetime | None
    matching: MatchingOpportunity


def matching_input(row: Opportunity) -> MatchingOpportunity:
    """The posting as the matching engine sees it (one definition for every caller)."""
    return MatchingOpportunity(
        title=row.title,
        description=row.description,
        location=row.location,
        degree_level=row.degree_level,
        study_year=row.study_year,
        skills=[skill.name for skill in row.skills],
        posted_at=row.posted_at,
    )


def _candidate(row: Opportunity) -> Candidate:
    return Candidate(
        id=row.id,
        updated_at=row.updated_at,
        title=row.title,
        description=row.description,
        organization=row.organization,
        location=row.location,
        degree_level=row.degree_level,
        study_year=row.study_year,
        deadline=row.deadline,
        posted_at=row.posted_at,
        matching=matching_input(row),
    )


# Only these columns are read for postings missing from the cache: no English
# translation (display only, loaded for the returned page) and no bookkeeping.
_COLUMNS = (
    Opportunity.id,
    Opportunity.updated_at,
    Opportunity.title,
    Opportunity.description,
    Opportunity.organization,
    Opportunity.location,
    Opportunity.degree_level,
    Opportunity.study_year,
    Opportunity.deadline,
    Opportunity.posted_at,
)


class CandidateCache:
    def __init__(self, ttl: float = TTL, max_entries: int = MAX_ENTRIES) -> None:
        self.ttl = ttl
        self.max_entries = max_entries
        self._entries: dict[UUID, tuple[float, Candidate]] = {}
        self._lock = threading.Lock()

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()

    def _fresh(self, key: UUID, stamp: datetime | None, now: float) -> Candidate | None:
        entry = self._entries.get(key)
        if entry is None:
            return None
        cached_at, candidate = entry
        if candidate.updated_at != stamp or now - cached_at > self.ttl:
            return None
        return candidate

    def candidates(self, db: Session, stamps: Iterable[tuple[UUID, datetime | None]]):
        """The candidates for these (id, updated_at) pairs, reading only what is missing."""
        stamps = list(stamps)
        now = time.monotonic()
        with self._lock:
            found = {key: self._fresh(key, stamp, now) for key, stamp in stamps}
        missing = [key for key, candidate in found.items() if candidate is None]
        for start in range(0, len(missing), CHUNK):
            rows = db.scalars(
                select(Opportunity)
                .where(Opportunity.id.in_(missing[start : start + CHUNK]))
                .options(load_only(*_COLUMNS), selectinload(Opportunity.skills))
            )
            loaded = [_candidate(row) for row in rows]
            with self._lock:
                if len(self._entries) + len(loaded) > self.max_entries:
                    self._entries.clear()
                for candidate in loaded:
                    self._entries[candidate.id] = (now, candidate)
                    found[candidate.id] = candidate
        # A posting deleted between the two queries is simply left out.
        return [found[key] for key, _ in stamps if found.get(key) is not None]


def page_rows(db: Session, ids: Sequence[UUID]) -> list[Opportunity]:
    """Full rows (with English text and skills) for the returned page, in ``ids`` order."""
    if not ids:
        return []
    rows = db.scalars(
        select(Opportunity)
        .where(Opportunity.id.in_(list(ids)))
        .options(selectinload(Opportunity.skills))
    )
    by_id = {row.id: row for row in rows}
    return [by_id[key] for key in ids if key in by_id]


CANDIDATES = CandidateCache()
