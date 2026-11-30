## C6 coverage comparison

> **SYNTHETIC FIXTURE DATA: the inputs are invented for testing.**
>
> Both runs are dry runs against the same catalogue. The difference shows what the extra sources would add under these inputs, not a measured change in the live catalogue.

Outcome | Baseline (C4/C5) | Extended (C4/C5 + C6) | Difference
--- | ---: | ---: | ---:
fetched | 3 | 7 | +4
rejected_by_scope | 1 | 2 | +1
failed_validation_or_processing | 0 | 0 | +0
duplicates_within_run | 0 | 1 | +1
existing_catalogue_matches | 1 | 2 | +1
potential_new | 1 | 2 | +1
unique_valid | 2 | 4 | +2
identity_and_provenance_reviews | 0 | 0 | +0
official_promotions | 0 | 1 | +1
closures_matched | 0 | 0 | +0

Details below describe the extended run.

Rates (share of fetched records): duplicate_rate: 0.429, rejection_rate: 0.286.
Source health: no alerts. Temporary page failures: 0.

### Search candidates

Step | Count
--- | ---:
candidates_received | 8
invalid_or_unapproved | 1
duplicate_candidates | 1
routed_to_official_pages | 6
fetch_or_verification_failed | 1
fetched_and_verified | 5

### Closure and freshness evidence

Code | Count
--- | ---:
official_http_404 | 1
official_posting_closed | 1
official_posting_present | 4
search_observations_partial | 2

### Failed or incomplete sources

Failed: careers.acme
Incomplete: search_verification_incomplete (1)

### Coverage by provider

Provider | Potential new | Catalogue matches | Rejected | Failed
--- | ---: | ---: | ---: | ---:
careers | 1 | 1 | 1 | 0
greenhouse | 1 | 1 | 1 | 0

Sources by reviewed country: DE: 1, unknown: 1.
STEM field: Reporting only: a fixed keyword list on the posting title. Anything it does not recognise stays unknown. C3 itself only checks that a posting is STEM.
