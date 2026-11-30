"""Summarize one ingestion report, or compare a baseline run with a C6 discovery run.

The input is the JSON that runs already export: ``IngestionReport.to_dict()``
(the C5 ``--report`` file) or ``DiscoveryReport.to_dict()``. This module only
reads those files and the local registry. It never fetches pages or opens a
database.

The counts come from the runner's own decisions in a dry run:

* ``potential_new``: would create a row. A posting that is already in the
  catalogue, or repeated in the same run, is never counted here.
* ``existing_catalogue_matches``: would update its own row, or matches a row
  owned by another source (kept as it is).
* ``unique_valid``: the two above together. Records held for an identity or
  provenance review are listed separately, not counted as valid.
"""

import argparse
import json
import re
from collections import Counter, defaultdict
from collections.abc import Iterable
from pathlib import Path

from .config import PROVIDERS, load_providers
from .coverage_inventory import summarize_coverage
from .dedupe import is_aggregator_source, is_official_source
from .normalize import clean_text
from .report import record_ref
from .sources.employers import REGISTRY, load_employers

WITHIN_RUN_DUPLICATES = frozenset(
    {"duplicate_provider_id", "duplicate_url", "duplicate_fingerprint", "duplicate_callback"}
)
CATALOGUE_DUPLICATE = "duplicate_stored_identity"
IDENTITY_REVIEWS = frozenset({"identity_conflict", "possible_aggregator_duplicate"})
CLOSURE_MATCHES = frozenset({"official_closure_would_inactivate", "official_closure_recorded"})
TEMPORARY_FAILURES = frozenset(
    {"official_timeout", "official_network_failure", "official_http_403", "official_http_429"}
)
INCOMPLETE_OBSERVATIONS = frozenset(
    {"career_snapshot_incomplete", "search_verification_incomplete"}
)
INVALID_CANDIDATES = frozenset({"invalid_candidate", "unapproved_url", "ambiguous_policy"})

DRY_RUN_CAVEAT = (
    "Both runs are dry runs against the same catalogue. The difference shows what the "
    "extra sources would add under these inputs, not a measured change in the live catalogue."
)
SYNTHETIC_LABEL = "SYNTHETIC FIXTURE DATA: the inputs are invented for testing."
STEM_FIELD_NOTE = (
    "Reporting only: a fixed keyword list on the posting title. Anything it does not "
    "recognise stays unknown. C3 itself only checks that a posting is STEM."
)

# Reporting-only STEM fields, checked in this order on the title. The first match wins.
STEM_FIELDS = (
    ("robotics_and_automation", r"robot\w*|automation|mechatronic\w*|autonomous|controls?"),
    (
        "data_and_ai",
        r"data|machine learning|ml|ai|artificial intelligence|deep learning|"
        r"computer vision|nlp|analytics|algorithm\w*",
    ),
    (
        "software_and_computing",
        r"software|developer|programming|computer science|informati\w*|"
        r"backend|frontend|full[- ]stack|devops|cloud|cyber\w*|security|it",
    ),
    (
        "electrical_and_electronics",
        r"electric\w*|electronic\w*|embedded|hardware|fpga|asic|"
        r"circuit\w*|semiconductor\w*|chip",
    ),
    ("physics_and_optics", r"physic\w*|optic\w*|photonic\w*|laser\w*|quantum"),
    (
        "mechanical_and_industrial",
        r"mechanic\w*|manufactur\w*|production|automotive|"
        r"aerospace|industrial|process engineering|maschinenbau",
    ),
    (
        "chemistry_and_life_sciences",
        r"chemi\w*|biolog\w*|biotech\w*|life sciences?|pharma\w*|"
        r"bioinformatic\w*",
    ),
    ("mathematics_and_quant", r"mathemati\w*|quantitative|quant|statistic\w*"),
)
_STEM_PATTERNS = tuple((name, re.compile(rf"\b(?:{words})\b", re.I)) for name, words in STEM_FIELDS)

# Country names that C3's Europe check already knows, as ISO codes. Cities are not
# mapped: a city alone is not proof of a country here.
COUNTRY_CODES = {
    "albania": "AL",
    "andorra": "AD",
    "austria": "AT",
    "österreich": "AT",
    "osterreich": "AT",
    "belarus": "BY",
    "belgium": "BE",
    "belgique": "BE",
    "belgië": "BE",
    "belgie": "BE",
    "bosnia": "BA",
    "bulgaria": "BG",
    "croatia": "HR",
    "cyprus": "CY",
    "czechia": "CZ",
    "czech republic": "CZ",
    "česko": "CZ",
    "denmark": "DK",
    "danmark": "DK",
    "estonia": "EE",
    "finland": "FI",
    "suomi": "FI",
    "france": "FR",
    "germany": "DE",
    "deutschland": "DE",
    "greece": "GR",
    "hungary": "HU",
    "magyarország": "HU",
    "iceland": "IS",
    "ireland": "IE",
    "éire": "IE",
    "eire": "IE",
    "italy": "IT",
    "italia": "IT",
    "kosovo": "XK",
    "latvia": "LV",
    "liechtenstein": "LI",
    "lithuania": "LT",
    "luxembourg": "LU",
    "malta": "MT",
    "moldova": "MD",
    "monaco": "MC",
    "montenegro": "ME",
    "netherlands": "NL",
    "holland": "NL",
    "nederland": "NL",
    "north macedonia": "MK",
    "macedonia": "MK",
    "norway": "NO",
    "norge": "NO",
    "poland": "PL",
    "polska": "PL",
    "portugal": "PT",
    "romania": "RO",
    "românia": "RO",
    "russia": "RU",
    "san marino": "SM",
    "serbia": "RS",
    "slovakia": "SK",
    "slovenia": "SI",
    "spain": "ES",
    "españa": "ES",
    "espana": "ES",
    "sweden": "SE",
    "sverige": "SE",
    "switzerland": "CH",
    "schweiz": "CH",
    "suisse": "CH",
    "svizzera": "CH",
    "turkey": "TR",
    "ukraine": "UA",
    "united kingdom": "GB",
    "uk": "GB",
    "great britain": "GB",
    "britain": "GB",
    "england": "GB",
    "scotland": "GB",
    "wales": "GB",
    "vatican": "VA",
}
_COUNTRY_PATTERN = re.compile(
    r"\b("
    + "|".join(re.escape(name) for name in sorted(COUNTRY_CODES, key=len, reverse=True))
    + r")\b",
    re.I,
)


def stem_field(title: str | None) -> str:
    """Reporting-only STEM field from a title, or ``unknown``. Never used to accept a posting."""
    text = clean_text(title) or ""
    for name, pattern in _STEM_PATTERNS:
        if pattern.search(text):
            return name
    return "unknown"


def posting_country(location: str | None) -> str:
    """ISO code when the location names exactly one known country; otherwise ``unknown``."""
    found = {
        COUNTRY_CODES[m.group(1).casefold()] for m in _COUNTRY_PATTERN.finditer(location or "")
    }
    return found.pop() if len(found) == 1 else "unknown"


def provenance(source: str) -> str:
    if is_aggregator_source(source):
        return "aggregator"
    return "official" if is_official_source(source) else "other"


def _outcomes(counters: dict, codes: Counter) -> dict:
    """Turn runner counters and issue codes into coverage outcomes."""
    potential_new = counters["would_create"] + counters["created"]
    existing = counters["would_update"] + counters["updated"] + codes[CATALOGUE_DUPLICATE]
    return {
        "fetched": counters["fetched"],
        "rejected_by_scope": counters["rejected"],
        "failed_validation_or_processing": counters["failed"],
        "duplicates_within_run": sum(codes[code] for code in WITHIN_RUN_DUPLICATES),
        "existing_catalogue_matches": existing,
        "potential_new": potential_new,
        "unique_valid": potential_new + existing,
        "identity_and_provenance_reviews": sum(codes[code] for code in IDENTITY_REVIEWS),
        "official_promotions": codes["official_source_promoted"],
        "closures_matched": sum(codes[code] for code in CLOSURE_MATCHES),
    }


def _rates(outcomes: dict) -> dict:
    fetched = outcomes["fetched"]

    def share(value: int) -> float | None:
        return round(value / fetched, 3) if fetched else None

    return {
        "duplicate_rate": share(
            outcomes["duplicates_within_run"] + outcomes["existing_catalogue_matches"]
        ),
        "rejection_rate": share(
            outcomes["rejected_by_scope"] + outcomes["failed_validation_or_processing"]
        ),
    }


def _discovery_funnel(discovery: dict) -> dict:
    """Follow search candidates from the input file to verified official pages."""
    codes = Counter(issue["code"] for issue in discovery["issues"])
    received = discovery["candidates_received"]
    invalid = sum(codes[code] for code in INVALID_CANDIDATES)
    duplicates = codes["duplicate_candidate"]
    routed = received - invalid - duplicates
    failed = codes["fetch_or_verification_failed"]
    return {
        "candidates_received": received,
        "invalid_or_unapproved": invalid,
        "duplicate_candidates": duplicates,
        "routed_to_official_pages": routed,
        "fetch_or_verification_failed": failed,
        "fetched_and_verified": routed - failed,
    }


def _configuration(inventory: dict) -> dict:
    totals = inventory["totals"]
    providers = inventory["providers"]
    return {
        "enabled_providers": sorted(name for name, item in providers.items() if item["enabled"]),
        "disabled_providers": sorted(
            name for name, item in providers.items() if not item["enabled"]
        ),
        "configured_employers": totals["configured_employers"],
        "enabled_employers": totals["employer_switch_enabled_employers"],
        "scheduled_sources": totals["scheduled_sources"],
        "approved_career_page_sources": totals["review_attested_official_sources"],
    }


def summarize_run(payload: dict, inventory: dict | None = None) -> dict:
    """Coverage summary for one exported report. Unknown values stay ``None``."""
    issues = payload.get("issues", [])
    codes_by_source: dict[str, Counter] = defaultdict(Counter)
    for issue in issues:
        codes_by_source[issue["source"]][issue["code"]] += 1
    all_codes = Counter(issue["code"] for issue in issues)

    # Country and sector come only from reviewed registry entries (career pages).
    registry = {source["source"]: source for source in (inventory or {}).get("sources", [])}
    by_source = {}
    for name, counters in sorted(payload["sources"].items()):
        entry = registry.get(name, {})
        source_codes = codes_by_source[name]
        by_source[name] = {
            "provider": name.partition(".")[0],
            "provenance": provenance(name),
            # Official pages fetched and checked in this run (career pages, search results).
            "page_verified": any(code.startswith("official_posting_") for code in source_codes),
            "status": counters.get("status", "completed"),
            "countries": entry.get("countries"),
            "sector": entry.get("sector"),
            **_outcomes(counters, source_codes),
        }
    by_provider: dict[str, Counter] = defaultdict(Counter)
    for item in by_source.values():
        by_provider[item["provider"]].update(
            {key: value for key, value in item.items() if isinstance(value, int)}
        )
    sources_by_country = Counter(
        country for item in by_source.values() for country in item["countries"] or ["unknown"]
    )

    discovery = payload.get("discovery")
    outcomes = _outcomes(payload["totals"], all_codes)
    return {
        "mode": "dry_run" if payload.get("dry_run") else "apply",
        "configuration": _configuration(inventory) if inventory else None,
        "discovery": _discovery_funnel(discovery) if discovery else None,
        "outcomes": outcomes,
        "rates": _rates(outcomes),
        "review_records": len(payload.get("review_records", [])),
        "source_health": dict(
            sorted(Counter(i["code"] for i in issues if i["stage"] == "health").items())
        ),
        "temporary_failures": sum(all_codes[code] for code in TEMPORARY_FAILURES),
        "freshness_evidence": dict(
            sorted(Counter(i["code"] for i in issues if i["stage"] == "freshness").items())
        ),
        "failed_sources": sorted(payload.get("failed_sources", [])),
        "incomplete_observations": {
            code: all_codes[code] for code in sorted(INCOMPLETE_OBSERVATIONS) if all_codes[code]
        },
        "by_provider": {name: dict(counts) for name, counts in sorted(by_provider.items())},
        "by_source": by_source,
        # Counts sources, not postings: a configured country is not a posting location.
        "sources_by_configured_country": dict(sorted(sources_by_country.items())),
        "stem_field_note": STEM_FIELD_NOTE,
    }


def new_postings(records: Iterable, payload: dict) -> list[dict]:
    """Verified official postings the dry run would add, with reporting-only labels.

    ``verified_at`` is when the official page was read: not an ingestion time and
    not a C8 last-seen time.
    """
    new = {
        (issue["source"], issue["record_ref"])
        for issue in payload.get("issues", [])
        if issue["code"] == "verified_posting_new"
    }
    postings = []
    for record in records:
        identity = record.source_id or record.source_url
        if (record.source, record_ref(record.source, identity)) not in new:
            continue
        postings.append(
            {
                "source": record.source,
                "provenance": provenance(record.source),
                "title": record.title,
                "organization": record.organization,
                "url": record.source_url,
                "location": record.location,
                "country": posting_country(record.location),
                "stem_field": stem_field(record.title),
                "official_identifier": getattr(record, "official_identifier", None),
                "verified_at": record.fetched_at.isoformat(),
            }
        )
    return sorted(postings, key=lambda item: (item["source"], item["url"] or ""))


def compare_runs(baseline: dict, extended: dict, *, synthetic: bool) -> dict:
    """Put two run summaries side by side. ``synthetic`` marks invented fixture inputs."""
    metrics = {
        key: {
            "baseline": baseline["outcomes"][key],
            "extended": extended["outcomes"][key],
            "difference": extended["outcomes"][key] - baseline["outcomes"][key],
        }
        for key in baseline["outcomes"]
    }
    return {
        "synthetic": synthetic,
        "caveat": DRY_RUN_CAVEAT,
        "metrics": metrics,
        "baseline": baseline,
        "extended": extended,
    }


def _table(headers: list[str], rows: list[list[object]]) -> list[str]:
    lines = [" | ".join(headers), " | ".join(["---"] + ["---:"] * (len(headers) - 1))]
    lines += [" | ".join(str(cell) for cell in row) for row in rows]
    return lines


def _render_details(summary: dict) -> list[str]:
    rates = ", ".join(f"{name}: {value}" for name, value in summary["rates"].items())
    health = ", ".join(f"{k} ({v})" for k, v in summary["source_health"].items()) or "no alerts"
    lines = [
        "",
        f"Rates (share of fetched records): {rates}.",
        f"Source health: {health}. Temporary page failures: {summary['temporary_failures']}.",
    ]
    if summary["discovery"]:
        lines += ["", "### Search candidates", ""]
        lines += _table(["Step", "Count"], [[k, v] for k, v in summary["discovery"].items()])
    lines += ["", "### Closure and freshness evidence", ""]
    evidence = summary["freshness_evidence"]
    lines += _table(["Code", "Count"], [[k, v] for k, v in evidence.items()]) if evidence else []
    lines += [] if evidence else ["None reported."]
    failed = summary["failed_sources"]
    lines += ["", "### Failed or incomplete sources", ""]
    lines.append("Failed: " + (", ".join(failed) if failed else "none"))
    incomplete = summary["incomplete_observations"]
    lines.append(
        "Incomplete: " + (", ".join(f"{k} ({v})" for k, v in incomplete.items()) or "none")
    )
    lines += ["", "### Coverage by provider", ""]
    lines += _table(
        ["Provider", "Potential new", "Catalogue matches", "Rejected", "Failed"],
        [
            [
                name,
                item.get("potential_new", 0),
                item.get("existing_catalogue_matches", 0),
                item.get("rejected_by_scope", 0),
                item.get("failed_validation_or_processing", 0),
            ]
            for name, item in summary["by_provider"].items()
        ],
    )
    countries = ", ".join(f"{k}: {v}" for k, v in summary["sources_by_configured_country"].items())
    lines += [
        "",
        f"Sources by reviewed country: {countries or 'none'}.",
        f"STEM field: {summary['stem_field_note']}",
    ]
    return lines


def render_postings(postings: list[dict]) -> str:
    """Readable list of the verified postings a dry run would add."""
    lines = ["## Verified postings that would be new", ""]
    if not postings:
        return "\n".join(lines + ["None."]) + "\n"
    lines += [
        "Country and STEM field are reporting-only labels; `unknown` means no reliable signal.",
        "",
    ]
    lines += _table(
        ["Title", "Employer", "Country", "STEM field", "Verified at", "Official page"],
        [
            [
                item["title"],
                item["organization"],
                item["country"],
                item["stem_field"],
                item["verified_at"],
                item["url"],
            ]
            for item in postings
        ],
    )
    return "\n".join(lines) + "\n"


def render_summary(summary: dict, *, synthetic: bool = False) -> str:
    lines = ["## Ingestion coverage summary", ""]
    if synthetic:
        lines += [f"> **{SYNTHETIC_LABEL}**", ""]
    lines += _table(["Outcome", "Count"], [[k, v] for k, v in summary["outcomes"].items()])
    return "\n".join(lines + _render_details(summary)) + "\n"


def render_comparison(comparison: dict) -> str:
    lines = ["## C6 coverage comparison", ""]
    if comparison["synthetic"]:
        lines += [f"> **{SYNTHETIC_LABEL}**", ">"]
    lines += [f"> {comparison['caveat']}", ""]
    lines += _table(
        ["Outcome", "Baseline (C4/C5)", "Extended (C4/C5 + C6)", "Difference"],
        [
            [name, item["baseline"], item["extended"], f"{item['difference']:+d}"]
            for name, item in comparison["metrics"].items()
        ],
    )
    lines += ["", "Details below describe the extended run."]
    return "\n".join(lines + _render_details(comparison["extended"])) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("baseline", type=Path, help="exported JSON report")
    parser.add_argument("extended", type=Path, nargs="?", help="report to compare against")
    parser.add_argument("--providers", type=Path, default=PROVIDERS)
    parser.add_argument("--employers", type=Path, default=REGISTRY)
    parser.add_argument("--json", action="store_true", help="print JSON instead of Markdown")
    parser.add_argument(
        "--synthetic", action="store_true", help="label the inputs as invented fixture data"
    )
    args = parser.parse_args(argv)
    try:
        inventory = summarize_coverage(
            load_employers(args.employers), load_providers(args.providers)
        )
        summaries = [
            summarize_run(json.loads(path.read_text(encoding="utf-8")), inventory)
            for path in filter(None, (args.baseline, args.extended))
        ]
    except (OSError, ValueError, KeyError, TypeError):
        parser.exit(2, "Coverage report could not read the reports or configuration.\n")
    if len(summaries) == 2:
        result = compare_runs(*summaries, synthetic=args.synthetic)
        text = render_comparison(result)
    else:
        result = {**summaries[0], "synthetic": args.synthetic}
        text = render_summary(summaries[0], synthetic=args.synthetic)
    print(json.dumps(result, ensure_ascii=False, indent=2) if args.json else text, end="")
    if args.json:
        print()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
