"""Supervised C6 live pilot: a read-only comparison of the C4/C5 baseline with C6 discovery.

What keeps it safe:

* Network access needs ``--live``. Only the approved career entries named with
  ``--select`` are read, through ``PinnedHTTPSTransport`` and its request and
  time budgets. Candidate URLs outside those approved routes are never fetched.
* Both runs are dry runs on one local SQLite catalogue copy, opened read-only.
  Hosted databases are refused. Nothing is written anywhere except the new
  report folder.
* The C4/C5 baseline is fetched once and replayed in both runs, so the
  comparison shows what C6 adds, not what changed between two live fetches.
* The scheduled ingestion (C5/C8 ``cli``) never imports this module.
"""

import argparse
import hashlib
import json
import sys
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session

from opportunity_api.core.database import Base
from opportunity_api.models import Opportunity, OpportunitySourceAlias

from .config import PROVIDERS, load_providers
from .coverage_inventory import summarize_coverage
from .coverage_report import (
    compare_runs,
    new_postings,
    provenance,
    render_comparison,
    render_postings,
    summarize_run,
)
from .discovery import SearchCandidate, run_discovery
from .discovery_import import load_candidates
from .persistence import OpportunityStore
from .prefetch import prefetch
from .registry import build_registry
from .runner import IngestionRunner
from .sources.base import SourceAdapter
from .sources.careers import CareerPageAdapter
from .sources.employers import REGISTRY, load_employers
from .sources.live_transport import PinnedHTTPSTransport

MAX_PILOT_CANDIDATES = 100


def read_only_engine(catalogue: Path):
    """Open an existing local SQLite file so that any write fails."""
    if not catalogue.is_file():
        raise ValueError("the catalogue copy must be an existing local SQLite file")
    return create_engine(f"sqlite:///file:{catalogue.resolve()}?mode=ro&uri=true")


def create_empty_catalogue(catalogue: Path) -> None:
    """A new local SQLite file with the catalogue schema and no rows."""
    if catalogue.exists():
        raise ValueError("refusing to overwrite an existing catalogue file")
    engine = create_engine(f"sqlite:///{catalogue}")
    Base.metadata.create_all(engine)
    engine.dispose()


def catalogue_provenance(session: Session) -> dict:
    """Owner and check metadata of the comparison catalogue. Unknown stays unknown."""
    rows = session.execute(select(Opportunity.source, Opportunity.is_active)).all()
    owners = {"official": 0, "aggregator": 0, "other": 0}
    for source, _active in rows:
        owners[provenance(source)] += 1
    verified = session.scalar(
        select(func.count(func.distinct(OpportunitySourceAlias.opportunity_id))).where(
            OpportunitySourceAlias.verified_at.is_not(None)
        )
    )
    return {
        "opportunities": len(rows),
        "active": sum(active for _source, active in rows),
        "owners": owners,
        # A verified official page is on record only for these rows.
        "with_verified_official_page": verified or 0,
        "with_last_seen_at": session.scalar(
            select(func.count())
            .select_from(Opportunity)
            .where(Opportunity.last_seen_at.is_not(None))
        ),
        "with_last_checked_on": session.scalar(
            select(func.count())
            .select_from(Opportunity)
            .where(Opportunity.last_checked_on.is_not(None))
        ),
    }


def run_pilot(
    *,
    catalogue: Path,
    candidates: Sequence[SearchCandidate],
    career_sources: Sequence[CareerPageAdapter],
    baseline_sources: Iterable[SourceAdapter],
    inventory: dict,
    out: Path,
    crawl_listings: bool = False,
    metadata: dict | None = None,
) -> dict:
    """Run both dry runs on one catalogue snapshot and write every report into ``out``."""
    out.mkdir(parents=True, exist_ok=False)  # never overwrite earlier evidence
    baseline_sources = list(baseline_sources)  # fetched once, replayed in both runs
    extra = list(career_sources) if crawl_listings else []
    engine = read_only_engine(catalogue)
    try:
        with Session(engine, autoflush=False, expire_on_commit=False) as session:
            catalogue_before = catalogue_provenance(session)
            store = OpportunityStore(session)
            baseline = IngestionRunner(store, dry_run=True, track_freshness=True).run(
                baseline_sources
            )
            extended = run_discovery(
                session,
                candidates,
                career_sources=career_sources,
                baseline_sources=[*baseline_sources, *extra],
            )
    finally:
        engine.dispose()

    baseline_payload, extended_payload = baseline.to_dict(), extended.to_dict()
    comparison = compare_runs(
        summarize_run(baseline_payload, inventory),
        summarize_run(extended_payload, inventory),
        synthetic=False,
    )
    records = [record for source in career_sources for record in source.verified_records]
    postings = new_postings(records, extended_payload)
    summary = {
        **(metadata or {}),
        "catalogue": catalogue_before,
        "candidates_received": len(candidates),
        "new_verified_postings": len(postings),
    }
    files = {
        "baseline.json": baseline_payload,
        "extended.json": extended_payload,
        "comparison.json": comparison,
        "new-postings.json": postings,
        "run.json": summary,
    }
    for name, payload in files.items():
        (out / name).write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    (out / "comparison.md").write_text(render_comparison(comparison), encoding="utf-8")
    (out / "new-postings.md").write_text(render_postings(postings), encoding="utf-8")
    return summary


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--live", action="store_true", help="confirm a supervised live run")
    parser.add_argument("--select", action="append", required=True, help="approved careers.<id>")
    parser.add_argument("--employers", type=Path, required=True, help="reviewed careers entries")
    parser.add_argument("--providers", type=Path, required=True, help="switches with careers on")
    parser.add_argument("--candidates", type=Path, required=True, help="CSV or JSON search results")
    parser.add_argument("--catalogue", type=Path, required=True, help="local SQLite copy")
    parser.add_argument("--empty-catalogue", action="store_true", help="create a new empty copy")
    parser.add_argument("--out", type=Path, required=True, help="new folder for the reports")
    parser.add_argument("--baseline-providers", type=Path, default=PROVIDERS)
    parser.add_argument("--baseline-employers", type=Path, default=REGISTRY)
    parser.add_argument("--crawl-listings", action="store_true", help="also read approved listings")
    parser.add_argument("--max-requests", type=int, default=60)
    parser.add_argument("--max-minutes", type=float, default=15)
    args = parser.parse_args(argv)
    if not args.live:
        parser.exit(
            2, "The pilot reads live employer pages. Add --live to confirm it is supervised.\n"
        )
    try:
        if args.empty_catalogue:
            create_empty_catalogue(args.catalogue)
        imported = load_candidates(args.candidates)
        if len(imported.candidates) > MAX_PILOT_CANDIDATES:
            raise ValueError("too many candidates for a supervised pilot")
        transport = PinnedHTTPSTransport(
            max_requests=args.max_requests, time_budget=args.max_minutes * 60
        )
        careers = build_registry(
            providers=args.providers,
            employers=args.employers,
            career_selection=args.select,
            career_transport=transport,
            live_pilot=True,
        ).resolve()
        baseline_registry = build_registry(
            providers=args.baseline_providers, employers=args.baseline_employers
        )
        inventory = summarize_coverage(
            load_employers(args.employers), load_providers(args.providers)
        )
    except (OSError, ValueError, TypeError) as error:
        parser.exit(2, f"Pilot configuration invalid: {error}\n")

    started = datetime.now(UTC).isoformat()
    print("Fetching the C4/C5 baseline once (public ATS feeds, as C5 does)...", file=sys.stderr)
    baseline = list(prefetch(baseline_registry.resolve()))
    metadata = {
        "started_at": started,
        "live": True,
        "selected_sources": sorted(args.select),
        "baseline_sources": len(baseline),
        "candidates_file_sha256": _sha256(args.candidates),
        "catalogue_sha256": _sha256(args.catalogue),
        "import_issues": [{"row": i.row, "code": i.code} for i in imported.issues],
        "budget": {"max_requests": args.max_requests, "max_minutes": args.max_minutes},
    }
    summary = run_pilot(
        catalogue=args.catalogue,
        candidates=imported.candidates,
        career_sources=careers,
        baseline_sources=baseline,
        inventory=inventory,
        out=args.out,
        crawl_listings=args.crawl_listings,
        metadata=metadata,
    )
    summary["finished_at"] = datetime.now(UTC).isoformat()
    summary["live_requests_sent"] = transport.requests_sent
    (args.out / "run.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n")
    print(f"Reports written to {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
