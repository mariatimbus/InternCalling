"""Render safe, compact ingestion quality evidence for the workflow summary."""

import argparse
import json
import sys
from pathlib import Path

from .report import safe_source


def render_report(payload: dict) -> str:
    lines = [
        "## Ingestion quality report",
        "",
        "Source | Fetched | Created | Updated | Would create | Would update | "
        "Inactivated | Duplicates | Rejected | Record failures | Source failures",
        "--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---:",
    ]
    fields = (
        "fetched",
        "created",
        "updated",
        "would_create",
        "would_update",
        "inactivated",
        "duplicates",
        "rejected",
        "failed",
        "source_failures",
    )
    for source, values in sorted(payload["sources"].items()):
        counts = [str(max(0, int(values.get(field, 0)))) for field in fields]
        lines.append(" | ".join([safe_source(source), *counts]))
    alerts = [
        item
        for item in payload.get("issues", [])
        if item.get("stage") in {"health", "freshness", "fetch"}
    ]
    lines += ["", f"Health/freshness notices: {len(alerts)}"]
    for alert in alerts:
        lines.append(f"- {safe_source(alert['source'])}: {safe_source(alert['code'])}")
    lines += [
        "",
        "Official links were not checked by this ingestion run; use the separate data audit.",
    ]
    return "\n".join(lines) + "\n"


def source_problems(payload: dict) -> list[str]:
    """Failed sources and health warnings: the run stays useful, but a person must look."""
    problems = [
        f"{safe_source(name)}: source failed"
        for name, values in sorted(payload["sources"].items())
        if values.get("status") == "failed" or int(values.get("source_failures", 0)) > 0
    ]
    problems += [
        f"{safe_source(item['source'])}: {safe_source(item['code'])}"
        for item in payload.get("issues", [])
        if item.get("stage") in {"health", "fetch"} and item.get("outcome") in {"warning", "failed"}
    ]
    return list(dict.fromkeys(problems))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument(
        "--fail-on-source-problems",
        action="store_true",
        help="exit 1 when a source failed or raised a health warning (turns the job red)",
    )
    args = parser.parse_args(argv)
    try:
        payload = json.loads(args.report.read_text())
        print(render_report(payload), end="")
        problems = source_problems(payload)
    except (OSError, ValueError, TypeError, KeyError):
        print("Ingestion report unavailable or invalid; inspect the retained artifact.")
        return 1
    if problems:
        print(f"\n**{len(problems)} source problem(s) need attention:**")
        print("\n".join(f"- {problem}" for problem in problems))
        if args.fail_on_source_problems:
            for problem in problems:  # also shown as annotations on the run page
                print(f"::error title=Ingestion source problem::{problem}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
