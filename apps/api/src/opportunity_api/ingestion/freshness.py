"""Count missing days only after healthy complete source snapshots; never delete."""

from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.orm import defer

from opportunity_api.models import IngestionSourceState, Opportunity, OpportunitySourceAlias

from .dedupe import utc
from .descriptions import load_missing_descriptions
from .normalize import canonical_url
from .official_coverage import covered_by_official_source
from .scope import assess_scope

# A board that has listed nothing for this many days has stopped publishing there
# (Spotify's Lever API, Dec 2026), it is not an outage. It is still reported, but as a
# note: it no longer turns every daily run red. Its stored postings are left alone,
# because they can stay open by direct link.
DORMANT_AFTER_DAYS = 7


class FreshnessTracker:
    def __init__(self, session, *, missing_limit=3, clock=None):
        if missing_limit < 2:
            raise ValueError("Use at least two healthy missing snapshots")
        self.session = session
        self.missing_limit = missing_limit
        self.clock = clock or (lambda: datetime.now(UTC))

    def assess(
        self,
        name,
        observations,
        source,
        report,
        *,
        dry_run=False,
        european_source=False,
        complete_listing=True,
    ):
        """Update seen/missing state for every stored row of one source.

        ``complete_listing`` is False for feeds that only show part of what is live
        (Arbeitnow shows a limited, changing window of its newest postings). For
        those, a posting missing from the feed proves nothing, so it is never
        counted as missing. Deadlines and the scope rules still hide postings.
        """
        now = self.clock()
        today = now.date()
        state_query = select(IngestionSourceState).where(IngestionSourceState.source == name)
        if not dry_run:
            state_query = state_query.with_for_update()
        state = self.session.scalar(state_query.execution_options(populate_existing=True))
        previous = state.fetched if state else 0
        fetched = source.fetched
        rejection = source.rejected / fetched if fetched else 0
        duplicates = source.duplicates / fetched if fetched else 0

        def alert(code, message):
            report.issue(name, None, "health", code, message, "warning")

        # Days since the source last listed anything (its last healthy snapshot).
        empty_days = (today - state.last_snapshot_on).days if state and fetched == 0 else 0
        dormant = empty_days >= DORMANT_AFTER_DAYS
        if dormant:
            report.issue(
                name,
                None,
                "health",
                "source_dormant",
                f"Source has listed nothing for {empty_days} days; check whether the "
                "employer moved its board, then disable or update it.",
                "info",
            )
        elif fetched == 0:
            alert(
                "source_zero" if previous else "source_empty",
                "Source returned no records; missing counters are unchanged.",
            )
        drop = previous >= 10 and fetched < previous * 0.2
        if drop and not dormant:
            alert(
                "source_volume_drop",
                "Source volume fell below 20% of the previous healthy snapshot.",
            )
        if fetched >= 20:
            if rejection > 0.95 and (state is None or rejection - state.rejection_ratio > 0.2):
                alert(
                    "high_rejection_ratio",
                    "Unusual rejection ratio; inspect scope and parser changes.",
                )
            if duplicates > 0.8 and (state is None or duplicates - state.duplicate_ratio > 0.2):
                alert(
                    "high_duplicate_ratio",
                    "Unusual duplicate ratio; inspect identities and source overlap.",
                )
        healthy = fetched > 0 and not source.failed and not source.source_failures and not drop
        if not healthy:
            source.freshness_skipped += 1
        # Only a healthy snapshot of a complete listing can show that a posting is gone.
        proves_absence = healthy and complete_listing
        if healthy and not complete_listing:
            report.issue(
                name,
                None,
                "freshness",
                "partial_listing",
                "Partial feed: postings missing from it are not counted as gone.",
                "info",
            )
        identities = set()
        urls = set()
        for identity, url in observations:
            if isinstance(identity, str) and identity:
                identities.add(identity)
            if isinstance(url, str):
                try:
                    urls.add(canonical_url(url))
                except ValueError:
                    pass
        # The description is only needed for the scope re-check of live rows, so it
        # is not read for the (many) hidden ones. Rows matched earlier in the same
        # run already have it loaded; the rest are filled in with one query.
        query = (
            select(Opportunity)
            .where(Opportunity.source == name)
            .options(defer(Opportunity.description), defer(Opportunity.description_en))
        )
        if not dry_run:
            query = query.with_for_update()
        rows = self.session.scalars(query.execution_options(populate_existing=True)).all()
        load_missing_descriptions(
            self.session,
            (row for row in rows if row.is_active),
            Opportunity.source == name,
            Opportunity.is_active,
        )
        for row in rows:
            seen = row.source_id in identities or row.url in urls
            expired = row.deadline is not None and utc(row.deadline) < now
            if seen:
                source.seen += 1
                if not dry_run:
                    row.last_seen_at = now
                    row.missing_runs = 0
            newly_checked = row.last_checked_on is None or row.last_checked_on < today
            missing = row.missing_runs or 0
            if proves_absence and newly_checked and not seen:
                missing += 1
                source.missing += 1
                if not dry_run:
                    row.missing_runs = missing
            reason = (
                "deadline_expired"
                if expired
                else "source_missing"
                if proves_absence and missing >= self.missing_limit
                else None
            )
            if (
                row.is_active
                and not reason
                and row.review_status != "approved"  # a reviewer's call outranks the rules
                and (
                    not assess_scope(
                        row.title, row.description, row.location, european_source=european_source
                    ).accepted
                    # An aggregator copy of a company we read directly (official_coverage.py).
                    or covered_by_official_source(row.source, row.organization)
                )
            ):
                # Rules tighten over time and a posting the source stopped listing is never
                # re-fetched. Hidden like a scope withdrawal: no reason, so it can return.
                source.inactivated += 1
                if not dry_run:
                    row.is_active = False
            if row.is_active and reason:
                source.inactivated += 1
                if not dry_run:
                    row.is_active = False
                    row.inactive_reason = reason
            if not dry_run and (healthy or seen) and newly_checked:
                row.last_checked_on = today
        if not dry_run and identities:
            self._touch_aliases(name, identities, now)
        # Retain the last positive baseline through outages and suspicious volume drops.
        if healthy and not dry_run and (state is None or state.last_snapshot_on <= today):
            if state is None:
                state = IngestionSourceState(source=name)
                self.session.add(state)
            state.last_success_at = now
            state.last_snapshot_on = today
            state.fetched = fetched
            state.rejection_ratio = rejection
            state.duplicate_ratio = duplicates
        if not dry_run:
            self.session.commit()

    def _touch_aliases(self, name, identities, now) -> None:
        """Log when this source last listed each identity, including secondary ones.

        Only a timestamp: inactivation above still looks at rows this source owns, so
        an aggregator's snapshot can never hide or revive an official posting.
        """
        ordered = sorted(identities)
        for start in range(0, len(ordered), 500):
            self.session.execute(
                update(OpportunitySourceAlias)
                .where(
                    OpportunitySourceAlias.source == name,
                    OpportunitySourceAlias.source_id.in_(ordered[start : start + 500]),
                )
                .values(last_seen_at=now)
                .execution_options(synchronize_session=False)
            )


def expire_past_deadlines(session, now: datetime | None = None) -> int:
    """Hide every live posting whose deadline has passed, from any source.

    Source freshness only visits configured feeds; hand-curated and seed postings
    otherwise stay live after their deadline. Never deletes; the caller commits.
    """
    now = now or datetime.now(UTC)
    result = session.execute(
        update(Opportunity)
        .where(Opportunity.is_active.is_(True), Opportunity.deadline < now)
        .values(is_active=False, inactive_reason="deadline_expired", updated_at=now)
        .execution_options(synchronize_session=False)
    )
    return result.rowcount or 0
