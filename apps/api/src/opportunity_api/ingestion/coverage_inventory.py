"""Report registry coverage without fetching postings or opening a database."""

import argparse
import json
from collections.abc import Iterable
from pathlib import Path

from .config import PROVIDERS, ProviderConfig, load_providers
from .sources.employers import REGISTRY, CareerEmployer, Employer, load_employers


def summarize_coverage(
    employers: Iterable[Employer | CareerEmployer], providers: ProviderConfig
) -> dict:
    """Describe configured sources, effective switches and recorded approval evidence."""
    by_provider = {
        name: {
            "enabled": enabled,
            "configured_sources": 0,
            "employer_switch_enabled_sources": 0,
            "scheduled_sources": 0,
            "offline_pilot_eligible_sources": 0,
        }
        for name, enabled in sorted(providers.model_dump().items())
    }
    sources = []
    configured_employers = set()
    employer_switch_enabled = set()
    ats_employers = set()
    scheduled_ats_employers = set()

    for entry in sorted(employers, key=lambda employer: employer.source_name):
        provider = by_provider[entry.provider]
        is_career_page = isinstance(entry, CareerEmployer)
        is_aggregator = entry.provider == "arbeitnow"
        scheduled = provider["enabled"] and entry.enabled and not is_career_page
        pilot_eligible = provider["enabled"] and entry.enabled and is_career_page
        provider["configured_sources"] += 1
        provider["employer_switch_enabled_sources"] += entry.enabled
        provider["scheduled_sources"] += scheduled
        provider["offline_pilot_eligible_sources"] += pilot_eligible

        employer_key = " ".join(entry.name.split()).casefold()
        if not is_aggregator:
            configured_employers.add(employer_key)
            if entry.enabled:
                employer_switch_enabled.add(employer_key)
            if not is_career_page:
                ats_employers.add(employer_key)
                if scheduled:
                    scheduled_ats_employers.add(employer_key)

        if is_career_page:
            family = "career_page"
            evidence_status = "review_attested"
            evidence = entry.verification.model_dump(mode="json")
        elif is_aggregator:
            family, evidence_status, evidence = "aggregator", "not_applicable", None
        else:
            family, evidence_status, evidence = "ats", "not_recorded", None

        sources.append(
            {
                "source": entry.source_name,
                "provider": entry.provider,
                "family": family,
                "display_name": entry.name,
                "configured_listing_url": (
                    entry.verification.official_listing_url
                    if is_career_page
                    else str(entry.careers_url)
                ),
                "employer_switch_enabled": entry.enabled,
                "scheduled": scheduled,
                "offline_pilot_eligible": pilot_eligible,
                "sector": entry.sector if is_career_page else None,
                "countries": list(entry.countries) if is_career_page and entry.countries else None,
                "official_source_evidence_status": evidence_status,
                "official_source_evidence": evidence,
                "observed_valid_opportunities": None,
            }
        )

    for source in sources:
        key = " ".join(source["display_name"].split()).casefold()
        source["employer_configured_on_ats"] = source["family"] != "aggregator" and (
            key in ats_employers
        )
        source["employer_scheduled_on_ats"] = source["family"] != "aggregator" and (
            key in scheduled_ats_employers
        )

    # Display name groups are an inventory heuristic. Opportunity and employer
    # identity reconciliation remain separate tasks.
    return {
        "providers": by_provider,
        "sources": sources,
        "totals": {
            "configured_sources": len(sources),
            "employer_switch_enabled_sources": sum(
                provider["employer_switch_enabled_sources"] for provider in by_provider.values()
            ),
            "scheduled_sources": sum(source["scheduled"] for source in sources),
            "aggregator_sources": sum(source["family"] == "aggregator" for source in sources),
            "configured_employers": len(configured_employers),
            "employer_switch_enabled_employers": len(employer_switch_enabled),
            "ats_configured_employers": len(ats_employers),
            "ats_scheduled_employers": len(scheduled_ats_employers),
            "review_attested_official_sources": sum(
                source["official_source_evidence_status"] == "review_attested" for source in sources
            ),
            "employers_with_observed_valid_opportunities": None,
        },
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--providers", type=Path, default=PROVIDERS)
    parser.add_argument("--employers", type=Path, default=REGISTRY)
    args = parser.parse_args(argv)
    try:
        inventory = summarize_coverage(
            load_employers(args.employers), load_providers(args.providers)
        )
    except (OSError, ValueError):
        parser.exit(2, "Coverage inventory could not read the source configuration.\n")
    print(json.dumps(inventory, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
