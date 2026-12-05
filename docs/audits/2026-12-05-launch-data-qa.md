# Launch data review (5 December 2026)

**Question:** are the internships students see real, open, not duplicated, and do
they link to the right official page?

**Short answer:** mostly yes for postings that come straight from an employer's
own job board. Not yet for Arbeitnow (the job aggregator that supplies over half
of the catalogue) and for the hand-curated lists. This branch fixes the two
Arbeitnow bugs and disables one broken source. The rest is listed below as data
actions and release notes.

## How the review was done

| Check | Data | Notes |
|---|---|---|
| What students see | Public API `GET /api/v1/opportunities`, all 230 active rows | Taken on 5 Dec 2026 around 20:00 UTC. Same data as the Jobs page (A7/B5). |
| Freshness state | Read-only SQL in the Supabase SQL editor | Only counts and short lists; no rows were changed. |
| Official pages | 77 postings opened with a small script: 3 per source, 12 from Arbeitnow | 1 request per second, normal browser user agent. |
| Postings the system thinks are gone | All 64 active rows with `missing_runs > 0`, opened one by one | |
| Code | `freshness.py`, `dedupe.py`, `runner.py`, the Arbeitnow adapter | To explain each finding. |

HTTP 404 and 410 were counted as closed. A redirect to the general careers page
or to an error page was also counted as closed. HTTP 403, 429 and 5xx were
counted as "could not check", never as closed.

## The catalogue in numbers

**Active postings: 230** at the start of the review (225 after the curated clean-up in finding 4), from 31 sources and 137 companies.

| Source family | Active | Inactive | Notes |
|---|---|---|---|
| Arbeitnow (aggregator) | 128 (56%) | 413 | Links go to arbeitnow.com, not to the employer. |
| Greenhouse | 43 | 142 | |
| Ashby | 24 | 38 | |
| Lever | 13 | 74 | |
| Curated lists (`maria_europe_master`, `seed_supplemental`, `official_review`) | 22 | 2 | Never checked automatically. |

Inactive rows by reason (669 in total):

| Reason | Rows | What it means |
|---|---|---|
| none (scope withdrawal) | 300 | The current scope rules no longer accept the role (e.g. not a student role). Hidden on purpose without a reason so they can come back if the rules change. |
| `source_missing` | 189 | Missing from its feed on 3 daily checks. |
| `review_status = pending` | 178 | Waiting for a human decision. |
| `deadline_expired` | 2 | Deadline passed. |

Countries (approximate, read from the location text): France 56, Germany 51,
Netherlands 30, United Kingdom 29, Switzerland 11, Ireland 9, Spain 5, Romania 4,
Serbia 4, Austria 3, Finland 3, Poland 3, others 1–2 each, 14 not recognised
(mostly small towns). Location text is not normalised ("Nederland",
"Netherlands", "The Netherlands"), so country filters can miss postings.

Rates from the latest C8 run (`ingestion_source_state`):

- **Duplicates inside one source:** 0% for every source.
- **Rejected by the scope rules:** 90–100% per source. This is expected: almost
  all jobs on these boards are not student roles.
- **Not seen in the last 3 days:** 0 active rows. But 64 active rows (28%) are
  already missing from their feed for 1–2 days (see finding 1).

Other checks:

- **Deadlines:** only 2 of 230 active postings have one. Both are date-only
  (stored as 00:00 UTC). None is in the past. Unknown deadlines stay empty.
- **Publication date:** missing on 22 rows (the curated lists). 16 active
  postings were published more than 180 days ago; the sampled ones are still
  open (e.g. Databricks 2027 internships).
- **Eligibility fields:** `degree_level` is set on 13 active rows, always by the
  deterministic parser. No AI-made value is stored: C7 suggestions only go to
  the ingestion report, and C7 is not on `main` yet.
- **History:** freshness only hides rows, it never deletes them. No inactive row
  has applications yet, so keeping application history could not be tested on
  real data.

## Findings

### 1. Arbeitnow postings were hidden although still open (fixed)

The Arbeitnow feed only shows a limited, changing window of its newest
postings (about 3,000). C8 treated a posting that is missing from the feed as
closed and hid it after 3 days.

Evidence: of the 55 active Arbeitnow postings that C8 counted as missing,
**48 were still open** and 7 were closed (HTTP 410). More than 30 of them had
already been missing on two daily checks, so they would have disappeared from
the app on the next check.

For official job boards the rule works: of 9 postings missing there, 8 were
really closed.

**Fix:** feeds can now declare `complete_listing = False`. For those, a missing
posting is no longer counted as missing. The deadline rule and the scope rules
still apply. Arbeitnow is the only feed marked this way. Regression tests:
`tests/test_ingestion_data_quality.py`.

### 2. The same internship was shown twice (fixed)

Arbeitnow republishes postings of companies whose own job boards we already
read. Its links point to arbeitnow.com, so the duplicate check (same provider ID
or same URL, on purpose) never matched them. Examples: Databricks Amsterdam,
HelloFresh Barleben, Doctolib AI Engineer Paris.

**Fix:** new module `ingestion/official_coverage.py`. If an Arbeitnow posting
belongs to a company that is enabled in `employers.json` with its own job board,
the Arbeitnow copy is skipped (`covered_by_official_source`). Copies already in
the catalogue are hidden by the next freshness check, like a scope withdrawal.
Regression tests in the same file.

Not covered by this fix: Optiver appears on Arbeitnow ("Optiverus") and in a
curated list. Optiver has no ATS feed in `employers.json`, so neither copy is
the "official feed". One Arbeitnow posting (Novar Nederland BV) was reposted
with a new ID; the old copy is already missing and was closed (HTTP 410).

### 3. A broken source went unnoticed for 5 days (fixed)

Cursor's Ashby job board answers HTTP 404 since 30 Nov 2026. The source was
still enabled. C8 flagged it only in the run summary, and the job stayed green.

**Fix:** `"enabled": false` for Cursor in `employers.json`.

### 4. Curated postings are never re-checked (checked by hand)

The 22 active postings from the curated lists have no `last_seen_at`: no feed
confirms them. All 22 official pages were opened on 5 Dec 2026:

| Result | Postings |
|---|---|
| Open | 15: IMC, QuantCo, Qualcomm (2, Workday says `canApply`), Stripe, Amazon (2), Optiver (2), TU Dresden, ISTA, Microsoft, SIG, ELLIS Tübingen, Cloudflare |
| Closed | 5: Rothschild Spring Insight (404), Sentry Intern and New Grad (404), Arm Vulkan Intern (404), JetBrains Campus Ambassador (listing removed) |
| Could not check automatically | 2, then checked in a browser: Citadel (HTTP 403 to scripts) shows the live "Discover Citadel" page, so it was marked open. NXP shows "Workday is currently unavailable" (service interruption), so it is left unchanged and must be re-checked. |

**Done on 5 Dec 2026** by hand in the Supabase SQL editor (not by the
ingestion), after a read-only preview of the same 20 rows:

- the 5 closed rows got `is_active = false` and `review_status = 'rejected'`,
  so no feed can republish them;
- the 15 open rows got `review_status = 'approved'`, `reviewed_at` and
  `last_checked_on`, with the check written in `review_reason`. Citadel got the
  same after the browser check, so 16 curated rows are now marked as checked.
  NXP is the only curated row still unchecked.

The `official_closed` reason was not used because its migration is not in
production yet. Nothing was deleted. Afterwards the public API listed **225**
active postings instead of 230. A closed row still opens by its direct link
with `is_active: false`, and the web app then shows "Closed on InternCalling"
and does not let students save it, so history is kept without showing the
posting as active.

These checks are one-off. Curated lists still need a periodic link check, or
should be retired after launch.

### 5. Closed postings stay visible for up to 3 days

Postings closed on official job boards are hidden only after 3 daily checks. In
the sample: HelloFresh (2 × 410), TomTom (404), Celonis (2, redirect to the
careers page), Mirakl (error page), Datadog (404), Doctolib (404). All of them
were already counted as missing and will be hidden by C8. This is the
documented C8 behaviour, listed here as a known limitation.

### 6. Production database is behind `develop`

The C6 migrations (`opportunity_source_aliases`, the `official_closed` reason)
are not applied in production. This is consistent today because the scheduled
ingestion runs the code on `main`, which does not have C6 yet. **They must be
applied before the release that brings C6 to `main`,** or ingestion will fail.

### 7. Scheduled ingestion does not fail when a source fails

The scheduled job runs with `--allow-partial` and without `--fail-on-anomaly`, so
a broken source or a health warning keeps the job green. That is how finding 3
went unnoticed. It also runs every 10 minutes, while C8 asked for a daily job,
and the Supabase project is over its free egress quota (restriction announced
from 3 Jan 2027 if it stays over). Owner: backend (Maria).

## Release notes (known limitations)

- About half of the catalogue comes from Arbeitnow. Its links open the
  Arbeitnow page, not the employer's page.
- An Arbeitnow posting that closes stays visible until its deadline passes or
  the scope rules drop it. A daily link check for Arbeitnow rows (HTTP 410 means
  closed) is the suggested follow-up.
- Postings closed on official job boards can stay visible for up to 3 days.
- Curated postings are not checked automatically (checked by hand once, on 5 Dec 2026).
- Location text is not normalised to countries.
- Only 2 active postings have a deadline.
- Matching Arbeitnow copies to official employers uses the company name. An
  unrelated company with exactly the same name as one of our employers would be
  skipped too.

## Files changed on `fix/dalia-data-quality`

| File | Change |
|---|---|
| `apps/api/src/opportunity_api/ingestion/freshness.py` | Partial feeds never count a posting as missing; aggregator copies of official companies are hidden. |
| `apps/api/src/opportunity_api/ingestion/official_coverage.py` | New: which Arbeitnow postings are covered by an official feed. |
| `apps/api/src/opportunity_api/ingestion/runner.py` | Skips covered Arbeitnow postings; passes the partial-feed flag to freshness. |
| `apps/api/src/opportunity_api/ingestion/sources/base.py`, `sources/ats.py`, `prefetch.py` | New `complete_listing` flag; `False` for Arbeitnow. |
| `apps/api/src/opportunity_api/ingestion/sources/employers.json` | Cursor disabled. |
| `apps/api/tests/test_ingestion_data_quality.py` | New regression tests (fail on the old code, pass on the new one). |
| `apps/api/tests/test_coverage_inventory.py` | Source counts minus one (Cursor). |
| `services/ingestion/README.md` | Partial feeds and official coverage explained. |

Tests: `uv run pytest` in `apps/api`: 1200 passed, 6 skipped, coverage 92.9%.
`ruff check`: clean. Ingestion fixture smoke test: OK.
