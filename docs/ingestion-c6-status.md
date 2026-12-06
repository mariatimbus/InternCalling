# C6 source discovery: acceptance status

Status on 30 November 2026, branch `feature/dalia-source-discovery`. All work
is proposed for review in one pull request to `develop`. Maria approved the
provenance and closure changes and a supervised read-only pilot of at most
three postings. The Synapticon
route was reviewed by Dalia on 30 November 2026 and the live pilot ran the same
day (results below). **C6 is not complete**: page results are still dry-run
only, and the migrations are not applied to any hosted project. ASML was
stopped because its terms are unclear, and EU Careers because its pages have no
`JobPosting`. The migrations are not
applied to any hosted project.

Status values: **met locally** (implemented and tested offline or on a local
PostgreSQL), **partially met**, **blocked** (needs a decision, an approval or a
live run) and **not implemented**. Paths are relative to
`apps/api/src/opportunity_api/ingestion` and `apps/api/tests`.

## Acceptance matrix

| Requirement | Current implementation | Files | Evidence | Status |
| --- | --- | --- | --- | --- |
| Read reviewed employer career pages | Approved listing, at most 20 postings, one strict JSON-LD `JobPosting` per page; employer, URL and ID must agree | `sources/careers.py` | `test_career_sources.py` | Met locally |
| Exact host and path, HTTPS, no credentials or odd ports | `CareerURLPolicy` | `sources/url_verification.py` | `test_career_url_verification.py` | Met locally |
| robots.txt (incl. Crawl-delay), no redirects, size and time limits | `CareerPageFetcher` | `sources/url_verification.py` | `test_career_url_verification.py`, `test_career_live_transport.py` | Met locally |
| Search queries and manual import | 24 query templates; CSV/JSON import, 500 rows, first URL kept | `discovery_queries.py`, `discovery_import.py` | `test_discovery_queries.py`, `test_discovery_import.py` | Met locally |
| Search results cannot bypass verification | Each candidate must match one approved policy and pass the page checks; search text is dropped | `discovery.py`, `runner.py` | `test_discovery_flow.py` | Met locally |
| Careers registry with review evidence, off by default | `CareerEmployer`; `careers` provider off; the C5/C8 registry never builds career adapters | `sources/employers.py`, `registry.py` | `test_career_registry.py` | Met locally |
| Additive provenance migration | `opportunity_source_aliases`: PK `(source, source_id)`, FK `ON DELETE RESTRICT`, index, RLS, `service_role` only, backfill with real timestamps | `supabase/migrations/20261130120000_*.sql`, `models/source_alias.py` | Local PostgreSQL 16 replay, `supabase/tests/source-aliases.sql`, existing RLS suites | Met locally (not applied to hosted) |
| Official source wins in either order (A, B) | Secondary identities become aliases; a verified official record promotes an aggregator row and keeps its UUID | `dedupe.py`, `persistence.py`, `runner.py` | `test_official_source_owns_a_shared_posting_in_either_order`, `test_source_provenance.py` | Met locally |
| Conflicting identities (C) are reviewed, never merged | `identity_conflict`; an alias never moves to another row | `dedupe.py`, `persistence.py` | `test_identity_aliased_to_one_row_and_url_of_another_is_a_conflict`, `test_failed_promotion_rolls_back_every_change` | Met locally |
| Transactions, idempotency, concurrent writers | One savepoint per decision; unique-constraint retry | `persistence.py` | `test_source_provenance_postgres.py` (4 races on PostgreSQL) | Met locally |
| UUIDs and applications preserved, no deletes | Updates in place; aliases block deletes | `persistence.py`, migration | SQLite and PostgreSQL tests | Met locally |
| Alias sightings never corrupt source freshness | C8 still decides on owned rows only; aliases log `last_seen_at` | `freshness.py` | `test_aggregator_snapshots_log_sightings_but_never_hide_an_official_row` | Met locally |
| `official_closed` migration | Check constraint extended | `supabase/migrations/20261130121000_*.sql` | Local PostgreSQL, `source-aliases.sql` | Met locally (not applied to hosted) |
| Verified closure hides a row; history kept; reopening only on official evidence and before the deadline | `close_officially`, `preview_closure`, reopen in `_apply`; 404/410/403/429/timeouts never close | `persistence.py`, `runner.py`, `sources/careers.py` | `test_source_provenance.py` | Met locally |
| Closures from real page runs written to the catalogue | Needs `allow_page_writes=True`, which no command sets | `runner.py` | Tests use the switch explicitly | **Blocked**: team decision on page writes |
| Freshness evidence kept apart; incomplete observations never hide postings | Fixed report codes; page sources skip the C8 tracker | `sources/careers.py`, `runner.py` | `test_career_sources.py`, `test_discovery_flow.py` | Met locally |
| Secure transport (public IP, pinned connection, TLS and SNI, no proxy or redirect, time, size, request and time budgets, retries) | `PinnedHTTPSTransport`, standard library only | `sources/live_transport.py` | `test_career_live_transport.py`; live pilot on 30 November 2026: robots.txt and 3 postings, 4 requests within a budget of 5 | Met for one reviewed source |
| Explicit, supervised live pilot | `pilot --live`; explicit selection; dry run on a read-only SQLite copy; C8 cannot reach it | `pilot.py`, `registry.py`, `runner.py` | `test_pilot.py`, `test_scheduled_ingestion_has_no_way_to_reach_the_live_pilot` | Met locally |
| Approved live employer routes | Synapticon (Personio), reviewed by Dalia on 30 November 2026, pilot only (outside the repository, off in production); ASML, EU Careers and 14 others stopped or unsupported (see below) | `../c6-pilot/pilot-employers.json` | Route review and live pilot | Met for the pilot (one source) |
| Structured `addressCountry` ISO codes expanded before C3 (C3 unchanged) | `country_name` with the full ISO 3166-1 alpha-2 table; only the country field; unknown or invalid values left as they are | `countries.py`, `sources/careers.py` | `test_country_extraction.py` (36 cases) | Met locally |
| Language-only canonical links; Personio identifier for reviewed entries | `_without_language`, `personio_account_id` (registry, exact account ID only); original identifier kept | `sources/careers.py`, `sources/employers.py`, `registry.py` | `test_personio_identity.py` (44 cases) | Met locally |
| Rolling deploy: old backend keeps writing during the migration | Old code (`f543aa2`) creates and updates rows on the migrated schema without aliases; new code reconciles those rows and adds missing aliases on demand | `persistence.py` | Old and new code run against the migrated PostgreSQL; `test_rows_written_by_the_previous_backend_without_aliases_still_reconcile` | Met locally |
| Coverage report: provider, company, country, STEM field, provenance, last check, rates, health | Run summaries, comparison, new-posting list with reporting-only country and STEM labels, catalogue owner and check counts | `coverage_report.py`, `pilot.py` | `test_coverage_report.py`, `test_pilot.py` | Met locally |
| Baseline versus extended comparison | Baseline fetched once, replayed in both dry runs on one catalogue snapshot | `pilot.py`, `discovery.py` | Synthetic snapshot; simulated live pilot test | Met locally (synthetic only) |
| More unique valid internships, measured live | Live dry run: +3 unique valid internships over the C4/C5 baseline, against an empty local catalogue copy | pilot reports | `../c6-pilot/reports/synapticon-001/` | Partially met: not measured against the production catalogue |
| Provenance and last-check data for every active published record | Schema and reporting exist. No authorized audit of the production catalogue | migration, `pilot.py` | none | **Blocked**: authorized catalogue audit |
| Tests, lint, formatting, docs, secret scan | Full API suite, PostgreSQL tests, Ruff, formatting, `git diff --check`, Gitleaks 8.30.1 on the 47 changed files and the full git history (0 findings). `test-fresh.mjs` not run: Node is not installed here | all | Local runs, 30 November 2026 | Met locally |
| Review and merge | One pull request to `develop`, with reviews from Maria (backend, migrations, RLS) and Dalia (ingestion) | all | PR checks and reviews | **Pending**: review and merge by an authorized person |

## Employer source review (30 November 2026)

Only `robots.txt`, terms pages, listing pages and sitemaps that robots.txt
points to were read, one request at a time, with the project user agent. **No
individual posting page was fetched**, because every route needs a recorded
human review first.

| Employer | What we found | Result |
| --- | --- | --- |
| ASML | robots.txt allows `/en/careers/` (it blocks only filter query parameters). The jobs sitemap that robots.txt lists has 871 URLs. 839 are English postings at `https://www.asml.com/en/careers/find-your-job/<slug>`: one path segment, no query, no trailing slash. 132 of those slugs name an internship, thesis, graduate, trainee or student role. The listing page is rendered by JavaScript. | **Stopped: terms unclear** (see below). No posting fetched. |
| EU Careers (EPSO) | robots.txt (`User-agent: *`) blocks only `/core/`, `/profiles/`, `/admin/`, `/search/`, `/user/...`, `/comment/reply/`, `/filter/tips`, `/node/add/`, `/media/oembed` and their `/index.php/` copies. It sets no crawl delay. `/jobs_en` returns static HTML with 20 links of the form `/jobs/<slug>_en`. The site's legal notice points to the europa.eu notice: EU content is licensed CC BY 4.0. | **Route ready for review.** Posting structure not yet checked. |
| KUKA | robots.txt allows `/en-de/`. The careers pages link to no job portal, and `/en-de/company/careers/jobs` returns 404. | Not supported: posting route not found. |
| Airbus | Even robots.txt returned an Incapsula bot challenge. Jobs run on Workday. | Excluded: we do not bypass bot protection, and Workday is not an approved route. |
| BMW Group | `www.bmwgroup.jobs` dropped the connection (HTTP/2 stream reset, and HTTP/1.1 failed too). | Excluded. |
| Microsoft | robots.txt answers with a redirect on both career hosts. | Excluded: redirects are refused. |
| Optiver | robots.txt allows the site. Jobs live at `/join-us/jobs/<team>/<city>/<slug>/`: three segments and a trailing slash. No student role was listed that day. | Not supported without widening the URL rules (not done). |
| Roche | robots.txt allows job pages. Postings use `/job/<id>/<title>`, two segments after the prefix. | Not supported without widening the URL rules (not done). |
| EMBL | `/jobs/` redirects to Workday (`embl.wd103.myworkdayjobs.com`). | Excluded. |
| imec (extra candidate) | robots.txt allows the site. The listing is rendered by JavaScript and the sitemap has no postings. | Not supported: posting route not found. |

### ASML: why it was stopped

The ASML terms of use apply to the visitor "and any organization you
represent". They say that, except as expressly provided, no part of the
websites "may be copied, reproduced, republished, uploaded, translated,
transmitted, embedded or distributed in any way to any other computer, server,
website or other medium for publication or distribution or for any commercial
enterprise without ASML's prior written consent". They grant no permission for
automated access.

A pilot copies pages to our computer to evaluate them for a job platform.
Whether that counts as a "commercial enterprise" is a legal question we cannot
settle. The terms are unclear for this use, so the source was not pursued.
Using ASML would need written consent or a legal review.

### EU Careers: why it was stopped

A manual check of `https://eu-careers.europa.eu/jobs/traineeship-positions_en`
found only a `BreadcrumbList` JSON-LD block and no `JobPosting`. The source
was dropped, and no special parser was written.

### Second source review (30 November 2026)

| Candidate | robots.txt | Terms | Posting format | Result |
| --- | --- | --- | --- | --- |
| Synapticon (Personio) | `Allow: /` | Standard copyright notice on synapticon.com. No clause on access, indexing or citation; the Personio board has no own terms | One `JobPosting`, employer "Synapticon", canonical `/job/<id>?language=en`, identifier `<id>-279341` | **Ready for review** (with the Personio rule) |
| TeamViewer (Teamtailor) | `/jobs/` allowed, `Content-Signal: search=yes, ai-input=yes, ai-train=no` | No reuse clause | `JobPosting`, but identifier `7814735` vs slug `7814735-…`, no canonical. The ID-only URL redirects | Not supported |
| ETH Zurich | `Allow: /` | Copying for private, scientific, non-commercial use; citation and links allowed | No JSON-LD at all | Not supported |
| Micropsi Industries (Personio) | `Allow: /` | No reuse clause | No open positions | Not available now |
| Inria | allows all | Copying or reuse prohibited without written permission | not fetched | Excluded |
| IQIP (Recruitee) | allows `/o/` | Copying, and even linking, prohibited without consent | not fetched | Excluded |
| Agile Robots, Energy Robotics (Personio) | `Disallow: /` | — | not fetched | Excluded |
| TNO, DESY, FZ Jülich, Personio SE | allowed | — | Multi-segment route, JavaScript redirect, no posting links, or 404 | Not supported |

One procedural slip: for Energy Robotics, the listing (`/`) was requested in
the same command as robots.txt, before reading the `Disallow: /` rule. That
single request returned 404, and the source was excluded.

### Route proposed for approval: Synapticon

| Item | Value |
| --- | --- |
| Official board | `https://synapticon.jobs.personio.de/` (linked from synapticon.com; 18 open positions, 9 STEM internships) |
| Posting route | `https://synapticon.jobs.personio.de/job/<numeric id>` |
| robots.txt | `User-agent: *` / `Allow: /` |
| Terms | synapticon.com impressum: "Diese Website steht unter dem Copyright der Synapticon GmbH, alle Rechte vorbehalten." No terms on the job board itself |
| Identity evidence | The JSON-LD identifier is `<position id>-279341`. `279341` is Synapticon's Personio account ID: it appears in the account-wide logo path `assets.cdn.personio.de/logos/279341/…` on the listing and the posting. Personio's documented XML feed (`/xml`, [docs](https://developer.personio.de/docs/retrieving-open-job-positions)) lists the same position IDs and titles. It documents no account ID. |
| Pilot postings | [2670369 Robot Software Integration Intern](https://synapticon.jobs.personio.de/job/2670369), [2670393 Robot Simulation Engineering Intern](https://synapticon.jobs.personio.de/job/2670393), [2670407 Electrical Engineering & System Integration Intern](https://synapticon.jobs.personio.de/job/2670407): all `intern`, `student`, Schönaich in the feed |

Offline check of posting 2670369 with the current code: the adapter accepts
it (`official_posting_present`, official identifier `2670369-279341`), and C3
accepts it as `in_scope`. The location is "Schönaich, Baden-Württemberg,
Germany". Earlier the adapter passed the ISO code `DE` through unchanged, and
C3's US-state rule read it as Delaware (`outside_europe`). The adapter now
expands structured country codes. C3 is unchanged. One side effect: C3 does
not know Israel, so an `IL` posting now goes to review instead of being
rejected as "Illinois".

### Live pilot result (30 November 2026)

Route reviewed by Dalia on 30 November 2026 (`reviewed_by: dalia`). The
configuration and reports live outside the repository in `../c6-pilot/`. The
command is the one in the README section "Run the supervised live pilot",
with `--select careers.synapticon`, the three candidates, `--empty-catalogue`
and `--max-requests 5 --max-minutes 5`.

| Measure | Result |
| --- | ---: |
| Candidates received | 3 |
| Rejected before fetching | 0 |
| Fetched and verified official postings | 3 |
| Accepted by C3 (no review) | 3 |
| Rejected by C3 | 0 |
| Duplicates within the run | 0 |
| Existing catalogue matches | 0 (empty local catalogue) |
| New unique valid opportunities | 3 |
| Live requests | 4 of 5 (robots.txt, 3 postings) |

| Outcome | Baseline (C4/C5) | Extended (C4/C5 + C6) | Difference |
| --- | ---: | ---: | ---: |
| fetched | 22,519 | 22,522 | +3 |
| rejected_by_scope | 22,308 | 22,308 | +0 |
| potential_new = unique_valid | 211 | 214 | +3 |
| duplicates, catalogue matches, reviews | 0 | 0 | +0 |

The three postings are Robot Software Integration Intern (2670369), Robot
Simulation Engineering Intern (2670393) and Electrical Engineering & System
Integration Intern (2670407). All three are in Schönaich, Germany, with
reporting-only STEM fields robotics_and_automation (2) and
electrical_and_electronics (1).

What these numbers mean:

- Both runs use the same baseline observations (169 public ATS feeds, fetched
  once) and the same catalogue snapshot. The +3 is what C6 adds that the C4/C5
  feeds do not.
- The catalogue copy is empty, because no sanitized production export was
  authorized. "Potential new" is therefore relative to that empty copy, not to
  the production catalogue. The catalogue file's SHA-256 is identical before
  and after the run.
- The 122 `high_rejection_ratio` alerts come from the baseline ATS feeds, which
  list mostly non-student roles. With no stored source baselines in a new
  catalogue, every such feed alerts once.
- The reports contain titles, links, counts and fixed messages, but no posting
  descriptions.

## Blockers

1. **More sources**: only one route (Synapticon) is reviewed. ASML stays
   stopped unless written consent or a legal review allows it.
2. **Writing page results**: closures and page postings are written only with
   `allow_page_writes=True`, which no command sets yet.
3. **Hosted migrations**: not applied, as instructed. Order, rolling-deploy
   behaviour and rollback are in the README section "Migrations, deployment
   order and rollback".
4. **Production catalogue audit**: provenance and last-check data for every
   active published record cannot be claimed without an authorized audit.
5. **Review and merge**: pending, by an authorized person after the checks pass.

## Synthetic comparison (fixture data)

Invented inputs, two dry runs against the same seeded catalogue. They show that
the counting is right. They do not show that the live catalogue grows.

| Outcome | Baseline (C4/C5) | Extended (C4/C5 + C6) | Difference |
| --- | ---: | ---: | ---: |
| fetched | 3 | 7 | +4 |
| rejected_by_scope | 1 | 2 | +1 |
| duplicates_within_run | 0 | 1 | +1 |
| existing_catalogue_matches | 1 | 2 | +1 |
| potential_new | 1 | 2 | +1 |
| unique_valid | 2 | 4 | +2 |
| official_promotions | 0 | 1 | +1 |

Of 8 search candidates, 1 was unapproved, 1 was repeated, 1 page returned 404,
and 5 pages were verified. Of those 5:

- one was new;
- one was already in the baseline feed;
- one was not STEM;
- one would take over an aggregator row (promotion);
- one was officially closed.

Full output:
[Markdown](../apps/api/tests/fixtures/coverage/synthetic_comparison.md) ·
[JSON](../apps/api/tests/fixtures/coverage/synthetic_comparison.json).
