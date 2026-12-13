# Opportunity ingestion

The C2 manual importer is `opportunity_api.ingestion.seed` in the existing backend
Python package, reusing its reviewed enums and database dependencies. From the root:

```powershell
uv run --project apps/api python -m opportunity_api.ingestion.seed
```

Default behavior is offline validation only. See
[the audited seed guide](../../database/seeds/README.md) for generation, deterministic
IDs, atomic upserts, rejection reports and the explicit `--apply` approval gate.
Do not run hosted imports or publish candidates without Dalia's approval.

## C6 source discovery (offline pilot)

### What C6 does and why

C4 and C5 read public ATS boards (Greenhouse, Lever, Ashby, SmartRecruiters)
and the Arbeitnow feed. Many European employers publish student roles only on
their own career sites, so those feeds miss them. C6 adds two more ways in,
without relaxing any C3 rule:

- **Direct career pages** for employers a person has reviewed and approved.
- **Search discovery**: people search with generated queries, and every result
  must be confirmed on an approved official page before it counts.

Page results are always a dry run, so nothing is published. By default the
pages come from saved fixtures. Only the supervised live pilot reads real
employer pages, and only reviewed ones. Acceptance status and open blockers are
in [the C6 status page](../../docs/ingestion-c6-status.md).

```text
query templates -> manual search -> candidates.csv / .json -> load_candidates()
  -> run_discovery(): match each URL to one approved policy
       (a reviewed career site, or an enabled ATS employer)
  -> CareerPageFetcher: robots.txt, exact host and path, public IP, no redirects
  -> CareerPageAdapter: one JobPosting whose employer, URL and ID agree
  -> C3 runner in dry-run mode -> JSON report -> coverage_report
```

### Registry configuration

Career sites live in the same `employers.json` array as the ATS employers. Each
entry records who reviewed which exact listing, and when. This example is
synthetic:

```json
{
  "provider": "careers",
  "identifier": "acme",
  "name": "Acme Robotics",
  "hostname": "careers.example",
  "listing_path": "/acme/openings",
  "posting_prefix": "/acme/jobs/",
  "sector": "robotics",
  "countries": ["DE"],
  "enabled": true,
  "verification": {
    "official_listing_url": "https://careers.example/acme/openings",
    "reviewed_on": "2026-11-30",
    "reviewed_by": "fixture-reviewer"
  }
}
```

- `sector` and `countries` are optional. Leave them out when you do not know
  them, and they will be reported as unknown.
- Career sites stay off twice: `"careers": false` in `providers.json`, and
  `enabled` defaults to `false` on each entry. The checked-in registry has no
  career entries.
- The registry used by C5 and the C8 schedule never builds career adapters,
  even with both switches on. Only an explicit `career_selection` together with
  a `FixtureTransport` does, through `build_registry()`.

### Career page extraction

`CareerPageAdapter` reads the approved listing, keeps at most 20 links under
`posting_prefix`, and opens each posting page. A posting is accepted only if:

- the page holds exactly one schema.org `JobPosting` (JSON-LD, strict parsing);
- `hiringOrganization.name` is the approved employer;
- every `url`, canonical link and `identifier` points to the page that was
  fetched. The last path segment becomes the posting ID.

A canonical link may carry exactly one language selector (`lang`, `language`
or `locale` with a value like `en` or `en-GB`). It is dropped only for this
comparison. Any other, repeated or ambiguous query (`?language=null`) is
rejected, and pages are still never fetched with a query.

Personio pages declare the identifier `<position id>-<account id>`. An entry
on a `*.jobs.personio.de` host may record its `personio_account_id` during the
route review. Only then does the adapter also accept that exact form, and only
with that account ID. The original identifier is kept as `official_identifier`
in the verified record and in the pilot's new-postings report.

Fields come only from that page. A missing field stays empty. The adapter
never guesses it. One field is translated: a two-letter ISO code in
`addressCountry` ("DE") becomes the country name ("Germany", see `countries.py`)
so that C3 does not read it as a US state. Invalid codes and existing names are
kept as written. `applicationStatus` (`open` or `closed`) and `validThrough`
become freshness evidence (see below).

### Query generation and manual import

`discovery_queries.build_queries(policies)` returns up to 24 search queries in
English, German and French for European STEM student roles. They target the
approved career hosts and the supported ATS hosts.

Save the search results as UTF-8 CSV or JSON. Only `url` is required. `query`,
`source` (default `manual`), `discovered_at` (ISO time with a time zone) and
`employer_hint` are optional. `title` and `snippet` are accepted but thrown
away: search text never becomes posting content.

```csv
url,query,source,discovered_at,employer_hint
https://careers.example/acme/jobs/robotics,Werkstudent Robotik Berlin,manual,2026-11-30T09:00:00Z,Acme Robotics
```

`discovery_import.load_candidates(path)` reads at most 500 rows and 256,000
bytes, keeps the first copy of each URL, and returns fixed diagnostic codes with
row numbers. It makes no network requests.

### Search candidate discovery

`discovery.run_discovery(session, candidates, ...)` needs a local SQLite
session. Each candidate must match exactly one approved policy. That is either
a reviewed career site (`career_sources`) or, when `ats_transport` is given, an
enabled ATS employer and provider. Greenhouse and SmartRecruiters IDs must be
numeric, Lever and Ashby IDs must be UUIDs. Query strings, fragments and extra
path segments are refused.

A matching page is read through the same `CareerPageAdapter` checks and then
goes through C3 under the official source name. Candidate problems are reported
as `invalid_candidate`, `unapproved_url`, `ambiguous_policy`,
`duplicate_candidate` or `fetch_or_verification_failed`.

Pass `baseline_sources=` (ordinary C4/C5 adapters) to run them first in the
same dry run. A candidate that repeats one of their postings is then a
duplicate, not a new opportunity.

### URL verification

`CareerURLPolicy` approves one lowercase hostname, one listing path and one
posting prefix. A URL is refused unless it:

- uses `https`, on the default port, with no user name or password;
- has no query, fragment, percent-encoding, backslash, `.` or `..` segment, or
  control character;
- has exactly one path segment after the posting prefix.

Relative links are resolved only against an approved page. `CareerPageFetcher`
then reads `robots.txt` first. A missing file (HTTP 404) means no rules. A
denial, or any other robots error, blocks the page. Before every request it checks that the destination is a public
unicast address. It accepts only HTTP 200, so redirects are refused. Each
request has a 5-second limit and responses are capped at 1 MB.

### Secure transport and the live pilot switch

`sources/live_transport.py` provides `PinnedHTTPSTransport`. It uses only the
standard library (`socket`, `ssl`, `http.client`), so no dependency changed.

- Every DNS answer must be public. One private, loopback, link-local or
  reserved answer is enough to refuse the request.
- TCP goes to that checked IP literal on port 443, and the peer is checked
  before TLS starts. The hostname is never looked up again, which blocks DNS
  rebinding. `http.client` ignores proxy environment variables.
- TLS checks the certificate against the original hostname, which is also the
  SNI and the `Host` header.
- DNS (at most 5 s, in a pool of two threads), connect and each read are
  bounded, and a timer closes the socket at the total deadline (5 s).
- Requests are at least one second apart, longer if `robots.txt` sets a
  `Crawl-delay` (above 10 s the site is refused). A request is retried once,
  only after a timeout, a dropped connection or HTTP 502/503/504.
- A request budget (default 60) and a time budget (default 15 minutes) stop
  the run. A stopped page is reported as `live_budget_exhausted`.

Live pages are never a default. Every layer asks for them by name:

- `CareerPageFetcher` refuses the live transport unless `live_pilot=True`.
- `build_registry()` accepts it only with `live_pilot=True` and an explicit
  `career_selection` of enabled, reviewed entries.
- The runner always treats live page sources as a dry run, even if page writes
  were allowed. ATS search candidates stay fixture-only.
- Only `python -m opportunity_api.ingestion.pilot --live` sets these switches.
  The C5 command and the C8 schedule never import it (a test checks the code
  and the workflows).

### Provenance: source aliases

`opportunity_source_aliases` (migration `20261130120000`) records every
`(source, source_id)` that published an opportunity. The row's own source
stays in `opportunities.source`. Each alias keeps `source_url`,
`first_seen_at`, `last_seen_at` and `verified_at`. `verified_at` is set only
when the employer's own page was read and checked. It is never backfilled.

Two records are the same posting only when the provider ID (or an alias) or
the exact canonical URL matches. Similar employer, title and location never
link them. In a page preview they only raise `possible_aggregator_duplicate`.

| Situation | Result |
| --- | --- |
| Official row exists, an aggregator sends the same posting | The aggregator's key becomes an alias. Nothing on the row changes. |
| Aggregator row exists, a verified official posting arrives | Promotion: same UUID and applications. The official source becomes the owner, its URL and fields replace the copy, and the aggregator key stays as an alias. Reported as `official_source_promoted`. |
| The identities point at two different rows | `identity_conflict` for review. Nothing is merged or deleted. |
| An aggregator replays the posting later, even with another URL | Found through its alias. It counts as a duplicate, never a new row. |

Every decision runs in one savepoint. If another writer stores the same
identity first, the unique constraints reject the second write, and the store
re-reads the catalogue and decides once more. Tests cover these races on
PostgreSQL. Source freshness still looks only at rows a source owns, so an
aggregator can never hide or revive an official posting. Aliases only log when
each source last listed the posting.

### Freshness evidence and official closure

Career pages and search results are partial observations. The runner never
gives them to the C8 tracker, so they cannot raise `missing_runs` or hide a
posting by their absence.

| Observation | Report code | Effect |
| --- | --- | --- |
| Open posting (`applicationStatus: open`) | `official_posting_active` | none |
| Posting present, status not stated | `official_posting_present` | none |
| Closed (`applicationStatus: closed`) | `official_posting_closed` | matching catalogue row: see below |
| Deadline passed | `official_deadline_expired` | none (C8 already hides expired rows) |
| HTTP 404 / 410 | `official_http_404` / `official_http_410` | review only: page gone, closure not proven |
| HTTP 403 / 429 | `official_http_403` / `official_http_429` | none: failed observation |
| Timeout, HTTP 5xx, network error | `official_timeout`, `official_network_failure` | none |
| TLS failure, malformed or ambiguous page | `official_response_unverified` | none, review |
| Listing cut short, search batch partly failed | `career_snapshot_incomplete`, `search_verification_incomplete` | none |

An explicit closure on a verified official page is matched to the catalogue
by alias, provider ID or exact URL. In a dry run it is reported as
`official_closure_would_inactivate`. When page writes are allowed
(`IngestionRunner(allow_page_writes=True)`, which no command sets yet), the
store hides the row with `inactive_reason = 'official_closed'` (migration
`20261130121000`) and stores the check time in the alias's `verified_at`.

- The row, its history and its applications stay.
- An existing `deadline_expired` reason is kept, never replaced.
- A secondary feed can neither rewrite nor reopen a closed row.
- Only a later observation from the official source can lift the closure,
  and only while the deadline has not passed. Normal review and publication
  rules then apply.

### Run the offline pilot

From `apps/api`, run the C6 tests, including the synthetic comparison:

```sh
uv run --locked pytest tests/test_career_registry.py tests/test_career_sources.py \
  tests/test_career_url_verification.py tests/test_career_live_transport.py \
  tests/test_discovery_flow.py tests/test_discovery_import.py \
  tests/test_discovery_queries.py tests/test_coverage_inventory.py \
  tests/test_coverage_report.py tests/test_ingestion_dedupe.py \
  tests/test_source_provenance.py tests/test_pilot.py --no-cov -q
```

The PostgreSQL race tests need a disposable local database with every
migration applied. They are skipped without it:

```sh
C6_POSTGRES_URL='postgresql+psycopg://postgres@/c6?host=/path/to/socket' \
  uv run --locked pytest tests/test_source_provenance_postgres.py --no-cov -q
```

Review the registry configuration (local files only):

```sh
uv run --locked python -m opportunity_api.ingestion.coverage_inventory
```

To try your own saved pages, put `pilot-providers.json` (with
`"careers": true`), `pilot-employers.json` (an entry like the example above),
`robotics.html` and `candidates.csv` in a working folder, and run this script
there with `uv run --project <path-to>/apps/api python offline_pilot.py`:

```python
import json
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from opportunity_api.core.database import Base
from opportunity_api.ingestion.discovery import run_discovery
from opportunity_api.ingestion.discovery_import import load_candidates
from opportunity_api.ingestion.registry import build_registry
from opportunity_api.ingestion.sources.url_verification import FixtureResponse, FixtureTransport

# Saved pages stand in for the employer's site. Nothing is fetched.
transport = FixtureTransport(
    {"careers.example": "93.184.216.34"},
    {
        "https://careers.example/robots.txt": FixtureResponse(b""),
        "https://careers.example/acme/jobs/robotics": FixtureResponse(
            Path("robotics.html").read_bytes()
        ),
    },
)
registry = build_registry(
    providers=Path("pilot-providers.json"),
    employers=Path("pilot-employers.json"),
    career_selection=["careers.acme"],
    career_transport=transport,
)
imported = load_candidates("candidates.csv")
print("import issues:", imported.issues)

engine = create_engine("sqlite://")  # or a local copy of the catalogue
Base.metadata.create_all(engine)
with Session(engine) as session:
    report = run_discovery(session, imported.candidates, career_sources=registry.resolve())
Path("extended.json").write_text(json.dumps(report.to_dict(), indent=2), encoding="utf-8")
print(report.ingestion.render())
```

### Run the supervised live pilot

Only after the route review on the [status page](../../docs/ingestion-c6-status.md)
is done. From the repository root, with a reviewed `pilot-employers.json`, a
`pilot-providers.json` that sets `"careers": true`, and the candidate URLs
collected by hand:

```sh
uv run --project apps/api python -m opportunity_api.ingestion.pilot --live \
  --select careers.synapticon \
  --employers ../c6-pilot/pilot-employers.json --providers ../c6-pilot/pilot-providers.json \
  --candidates ../c6-pilot/candidates.csv \
  --catalogue ../c6-pilot/catalogue.db --empty-catalogue \
  --out ../c6-pilot/reports/001 \
  --max-requests 60 --max-minutes 15
```

- Without `--empty-catalogue`, `--catalogue` must be an existing local SQLite
  copy. It is opened read-only. Hosted databases are not accepted.
- The C4/C5 baseline comes from the normal registry (`--baseline-providers`
  and `--baseline-employers` override it). It is fetched once from the public
  ATS feeds, exactly as C5 does, and replayed in both runs.
- `--crawl-listings` also reads the approved listing pages (at most 20
  postings each).
- Keep pilot inputs and reports outside the repository (here `../c6-pilot/`).
  `../c6-pilot/reports/001/` must not exist yet. It receives `baseline.json`,
  `extended.json`, `comparison.json`, `comparison.md`, `new-postings.json`,
  `new-postings.md` and `run.json` (budgets, request count, input hashes).

### Read the coverage report

`coverage_report` reads exported JSON reports: a C5 `--report` file,
`DiscoveryReport.to_dict()`, or the pilot's `baseline.json` and
`extended.json`. With one file it prints a summary. With two it compares them.
Add `--json` for machine-readable output and `--synthetic` when the inputs are
invented.

```sh
uv run --locked python -m opportunity_api.ingestion.coverage_report extended.json \
  --providers pilot-providers.json --employers pilot-employers.json --synthetic
uv run --locked python -m opportunity_api.ingestion.coverage_report baseline.json extended.json --json
```

| Outcome | Meaning |
| --- | --- |
| `potential_new` | Would create a row: valid, not in the catalogue, not repeated in the run. |
| `existing_catalogue_matches` | Already in the catalogue, under its own source or another one (including promotions). |
| `unique_valid` | The two above together. |
| `duplicates_within_run` | Repeats a posting already processed in the same run. |
| `rejected_by_scope` / `failed_validation_or_processing` | Stopped by C3. |
| `identity_and_provenance_reviews` | Held for a person to decide. Never counted as valid. |
| `official_promotions` | Aggregator rows an official posting would take over. |
| `closures_matched` | Catalogue rows an official closure would hide (or hid). |

The report also gives duplicate and rejection rates, source-health alerts,
temporary page failures, and each source's provenance (`official`,
`aggregator`, `other`), including whether its pages were verified in this run.

Country and sector per source come only from reviewed career entries. For new
postings the pilot adds two **reporting-only** labels, never used to accept a
posting:

- country: an ISO code when the location names exactly one known European
  country, otherwise `unknown`. A city alone is not enough;
- STEM field: the first match in a short keyword list on the title, otherwise
  `unknown`.

`verified_at` in these lists is when the official page was read. It is not an
ingestion time and not a C8 `last_seen_at`.

The [synthetic comparison](../../apps/api/tests/fixtures/coverage/synthetic_comparison.md)
is rebuilt by `tests/test_coverage_report.py`. It shows that the counting is
right. It does **not** show that the live catalogue would grow.

### Migrations, deployment order and rollback

1. `20261130120000_opportunity_source_aliases.sql`: new server-only table, RLS
   on, `service_role` only, then backfill of every existing row's own identity
   with its real `created_at` and `last_seen_at`.
2. `20261130121000_official_closed_reason.sql`: the `inactive_reason` check
   also accepts `official_closed`.

Order: review, then `npx supabase db push --dry-run`, then apply both
migrations on the development project. Run `npm run db:test`, and only then
deploy the backend that reads aliases. A backend that reads aliases needs the
table, so do not deploy it first.

The old backend keeps working on the new schema. This was checked by running
the `develop` code against the migrated database. It ignores the alias table,
never writes `official_closed`, and keeps inserting rows without alias rows
while the rollout is in progress. The new backend handles those rows: their
owner identity is still read from `opportunities`, and missing aliases are
added when a secondary feed or a promotion needs them. To fill in the owner
aliases of rows created during the rollout, you can rerun the backfill. It is
optional and safe to repeat:

```sql
INSERT INTO public.opportunity_source_aliases
  (source, source_id, opportunity_id, source_url, first_seen_at, last_seen_at)
SELECT source, source_id, id, url, created_at, last_seen_at
FROM public.opportunities
ON CONFLICT (source, source_id) DO NOTHING;
```

Rollback: the backend can go back to the previous version at any time.
Reverting migration 2 needs every `official_closed` row to get another reason
first. Dropping the alias table loses the recorded secondary identities and
check times, so export it first. Neither rollback touches opportunities or
applications.

### Known limitations

- One employer route (Synapticon) is reviewed, for the pilot only. Its first
  live dry run is on the status page. ASML was stopped because its terms are
  unclear for this use.
- Page results are dry-run only. Writing them, official closures included,
  needs `allow_page_writes=True`, which no command sets, and a team decision.
- If two official sources disagree about a closure, the latest observation
  wins.
- `getaddrinfo` cannot be cancelled. A stuck lookup holds one of two DNS
  threads until the system gives up, and later lookups then time out (the
  pilot fails closed).
- Listings are limited to 20 postings per run, and search results are partial
  by design. Neither can show that a posting disappeared.

## C5 command-line ingestion

Run from the **outer repository root**, not a nested checkout. Install the backend's
locked dependencies with `uv sync --project apps/api --python 3.13 --frozen`.

All enabled ATS companies, through the shared C3/A15 runner:

```sh
uv run --project apps/api python -m opportunity_api.ingestion.cli --apply --report /tmp/ingestion-apply-001.json
```

The same configured sources and transformations, with zero database writes:

```sh
uv run --project apps/api python -m opportunity_api.ingestion.cli --dry-run --report /tmp/ingestion-preview-001.json
```

Both commands fetch **live public job boards**. Dry-run prevents database writes, not HTTP
requests. Automated tests substitute the saved C4 responses and never contact live boards.
For a fully offline fixture smoke check, use the existing smoke command below.

### Configuration and credentials

- `DATABASE_URL` must be explicitly set in the process environment or the root `.env`.
  The existing `APP_DATABASE_URL` alias is also accepted. No ingestion command falls back
  to the backend's default SQLite file. Run from the root so settings load that `.env`.
- Use the existing `postgresql+psycopg://` server-side connection to an already migrated
  database. Supabase direct/session-pooler connections use TLS (`sslmode=require` or
  certificate verification). No Supabase service-role API key, Auth JWT or Supabase SDK
  is required by C5. Database passwords remain server/CI secrets.
- For development and tests use an existing disposable local SQLite catalogue or local
  PostgreSQL. The CLI never creates schema. SQLite requires a real existing file; CLI
  in-memory URLs and custom URI parameters are refused. Test setup creates its own schema.
- Non-local PostgreSQL persistence additionally requires `--allow-hosted` alongside
  `--apply`. This acknowledges the target; it does not replace the team's approval of
  hosted imports. No hosted ingestion was performed during C5 development or tests.
- Database URLs are not CLI arguments, source configuration or report fields. Never put
  privileged values in `apps/web`, `NEXT_PUBLIC_*`, committed config, fixtures or logs.

Provider switches live in
`apps/api/src/opportunity_api/ingestion/sources/providers.json`:

```json
{"greenhouse": true, "lever": true, "smartrecruiters": false, "ashby": true, "arbeitnow": true}
```

Every supported provider must have a JSON boolean; unknown keys and coerced strings
are rejected (`ashby`/`arbeitnow` default to off when absent). SmartRecruiters is off:
its `robots.txt` now disallows every crawler except LinkedIn's. Ashby uses the public
posting API; Arbeitnow is a free multi-company board (newest 10 pages per run, with
postings linking back to Arbeitnow). Company switches remain in the adjacent `employers.json` registry.
A company runs only when **both** its provider and company entry are enabled. Preserve
existing source keys (`provider.identifier`) and provider IDs across configuration edits.
The registry currently enables 20 companies; endpoint availability can change.

Override either file with `--providers /path/to/providers.json` and/or
`--employers /path/to/employers.json`. Overrides follow the same schema and contain no
headers, API credentials or arbitrary API endpoint URLs. A configuration enabling no
sources fails before opening the database. Registry construction itself performs no I/O
beyond reading these local configuration files.

### Architecture, identity and dry-run guarantees

```text
provider AND employer switches -> shared registry -> C4 adapters -> RawOpportunity
  -> C3 normalize/clean -> scope -> validate -> final scope -> dedupe
  -> A15 OpportunityStore (apply) OR read-only preview (dry-run) -> JSON report
```

C3 stage order and review safeguards are preserved. All roles enter C3, including
out-of-scope roles. No adapter receives a database session or writes opportunities.
The seed importer remains a separate reviewed workflow; C5 introduces no second persistence
implementation, migrations, ingestion HTTP endpoint or scheduler.

A15 updates matched opportunities in place. It retains canonical UUIDs and application
foreign keys rather than deleting/reinserting rows. Existing identity priority remains
provider/source ID, canonical URL, then conservative fingerprint. UUID stability means
stable across imports into the same catalogue, not identical UUIDs across rebuilt databases.
An unchanged matched replay counts as `updated` for A15 compatibility. Changed/reviewed
postings remain subject to C3's publication rules; ingestion never auto-publishes.

Dry-run uses the same transformations and `Deduplicator` identity matcher. A detached,
run-local snapshot carries preceding predicted URL/provider-ID changes across source
boundaries. If posting A moves from URL X to Y and posting B reuses X, preview reports
one would-update and one would-create, matching sequential apply. The snapshot reloads
for each run, preserves existing canonical UUIDs, and gives new predictions no invented
UUID. It never mutates SQLAlchemy ORM objects. `preview()` distinguishes would-create,
would-update and cross-source/weak duplicates without upsert, publication holds, flush,
commit or schema creation.
SQLite opens with `mode=ro` plus `query_only`; PostgreSQL starts each transaction with
`SET TRANSACTION READ ONLY`. The configured existing catalogue is read to predict updates;
the exported JSON is a **local report file**, not a database write. A preview cannot
predict later concurrent changes, constraint failures or a future source response.

### Failure handling and reports

The CLI emits UTF-8 JSON to stdout and optionally to a new `--report` file. Existing report
paths are refused before fetching or writing the database. Parent directories must exist.
The requested report is written and flushed before stdout, so a closed stdout pipe cannot
prevent artifact export. Stdout failure returns code 1 without rerunning ingestion; a
broken OS pipe is handled without a second interpreter-shutdown flush error. If file export
fails, stdout is still attempted independently. Database commits and filesystem exports
are not one atomic transaction. A setup failure can leave a reserved empty report file;
use a new filename for the next attempt.

Reports contain run UUID, UTC start/end timestamps, mode, per-source status and counters:
`fetched`, `accepted`, `created`, `updated`, `duplicates`, `rejected`, `failed`,
`would_create`, `would_update`, `review_required`, and `source_failures`.

- `failed` counts record-processing failures; `source_failures` counts source fetch/commit
  failures. A timeout before any records means `fetched=0`, `failed=0`,
  `source_failures=1`, source status `failed`, and an entry in `failed_sources`.
- `accepted` retains C3's initial-scope admission meaning, including review records;
  it is not an additional terminal outcome to sum with created/failed/duplicates.
- Rejection, validation, duplicate, timeout/HTTP/JSON and commit issues contain controlled
  reasons and hashed record references. Raw exceptions, URLs and payloads are omitted.
- Known malformed records skipped inside a C4 parser currently produce a source failure;
  the runner cannot invent a precise record count for inputs the adapter did not emit.

Existing record savepoints and per-source commits isolate failures. A partial source can
retain previously yielded valid rows. Failed commits roll back that source, correct
success counts and allow later sources to complete. Review conflicts stay in the review
report rather than being merged unsafely. Retain this report for review evidence.

Exit codes: `0` for a completed run without record/source failures; `1` for execution,
record/source failure or export failure; `2` for argument/configuration errors or an
unavailable report destination. Rejections/review flags alone do not make the CLI fail.
A partial failure is reported after healthy sources have completed.

### C5 automated verification

From `apps/api` (all test databases are disposable and local):

```sh
uv run pytest tests/test_ingestion_integration.py tests/test_ingestion_cli.py tests/test_ingestion_preview.py --no-cov
uv run pytest
uv run ruff check .
uv run python -m opportunity_api.ingestion.smoke
```

Integration coverage includes all three actual ATS parsers from saved fixtures, repeated
runs and real updates, stable canonical UUIDs, application FK/status/notes preservation
with SQLite FK enforcement enabled, provider/company switches, full JSON reporting,
source-failure isolation and safe errors. Dry-run tests reject attempted SQL DML/DDL and
flush/commit/upsert calls, compare persisted IDs/values/timestamps, and verify that SQLite
itself refuses writes. Regression tests cover URL moves/reuse within a batch and across
sources, repeated previews, native-ID adoption, duplicate classification, preserved UUIDs
and application links. Stdout write/flush failures and a closed OS pipe must still retain
the requested JSON artifact, return 1 and ingest only once. Actual connection exceptions
are injected at a local engine connect event and checked for credential redaction.

A focused test exercises real SQLAlchemy begin events and proves that the PostgreSQL
`SET TRANSACTION READ ONLY` hook precedes queries in each transaction. It intercepts that
statement on an in-memory SQLite engine; it is not a PostgreSQL-server test. No local
PostgreSQL tools or Docker were available during verification, so PostgreSQL write rejection,
constraints and hosted RLS remain unverified. Database-routing/hosted-apply checks never
connect to PostgreSQL. No hosted test or additional database dependency was introduced.

## Pipeline (A14 / A15 / C3 / C4 / C5)

The automated ingestion path is distinct from the reviewed C2 seed importer:

```text
adapter -> RawOpportunity -> normalize/clean -> scope -> validate -> final scope -> dedupe -> persist -> report
```

C3 is entirely offline. It adds no database columns, migrations, public endpoints or dependencies.
`RawOpportunity`, `SourceAdapter`, `NormalizedOpportunity` (still importable from `persistence`)
and `IngestionRunner.run(adapters)` retain their existing interfaces. C4 provides public ATS
adapters; C5 assembles them using `registry.build_registry()` and a server-only CLI. The
legacy `registry.register()`/`resolve()` helpers still manage an explicitly populated registry;
the CLI uses a fresh configured registry, not import-time global registration.

### Deterministic normalization

`normalize.py` returns a field mapping consumed by `validate.py` and the existing normalized model.
Titles, organizations and locations collapse whitespace, including newlines and nonbreaking spaces.
Descriptions are converted from HTML to plain readable text with paragraph/list boundaries and
entities decoded; comments, script/style/noscript/template contents are omitted. This is text
extraction, not an HTML renderer or a browser sanitizer; CSS-hidden content is not evaluated.

URL canonicalization lowercases scheme/host, IDNA-encodes hostnames, removes default ports and
normalizes query encoding. It retains path case/trailing slashes, essential query keys, repeated
keys and their order, unknown keys, and fragments (which can identify SPA job postings). It never
forces HTTP to HTTPS, rewrites a provider path or assumes that www/non-www domains are aliases.
Only these case-insensitive tracking keys are removed:

```text
utm_source utm_medium utm_campaign utm_term utm_content utm_id
 gclid dclid fbclid msclkid mc_cid mc_eid igshid _ga _gl gh_src
```

Unknown `utm_*` keys and generic `source`, `ref`, `lang`, `id`, `jobId` parameters are preserved.
URLs require HTTP(S), a hostname, standard HTTP/HTTPS ports and no user/password, whitespace or
known credential query keys (`access_token`, `api_key`, `password`, `client_secret`). This validates
the supplied link shape; it does not certify domain ownership or follow redirects/network links.
Missing official URLs are held in the review report; C3 does not invent a public link or URN.

Dates accept ISO calendar dates, explicitly timezone-aware ISO datetimes, or an English named-month
calendar date (for example `3 February 2027`). Datetimes are converted to UTC. Date-only values
use midnight UTC as the existing storage convention, not an asserted official closing time.
Locale-ambiguous dates, invalid dates and naive timestamps become None plus a review diagnostic.
Missing dates remain None; neither absence nor future dates imply an open/public opportunity.
The ingestion fetch time is not a posting/publication date.

Degrees accept only the exact bachelor/master/both vocabulary and clear combinations/aliases
(BSc/MSc/undergraduate). Negations, preferences, equivalent-experience alternatives and unsupported
wording stay None with a review diagnostic. Study years accept standalone explicit years 1-6,
closed ascending ranges and lists; lists are sorted/unique. Boolean/coerced or out-of-range years
are rejected by validation. No recommendation group is used as eligibility. `2+`, completed years
by a future start, graduation windows, penultimate/final years and degree-duration alternatives
remain None with review required. The original source description is preserved as cleaned text;
review consumers should retrieve the original posting when separate raw eligibility fields need
inspection. No extra raw-payload or academic-rule database fields were introduced.

Review metadata is carried separately from database fields. `validate()` explicitly copies
`_review_notices` and `_requires_review` when rebuilding a `NormalizedOpportunity`; it never
expects `model_dump()` to include private attributes. The runner accumulates source/hook notices
independently and checks raw normalization notices even when a custom normalizer returns a new
model or drops metadata. Validator/dedupe hooks cannot clear this accumulated review requirement.

### Scope: accepted, rejected, review

Scope evaluates the normalized text, before persistence. Existing English/German/French role
patterns remain: intern/internship, working student, Werkstudent, Praktikant/Praktikum,
stage/stagiaire, placement and student worker/assistant/job. A generic student/trainee title needs
review; titles without a student-role signal are rejected. Tech/STEM uses the explicit bounded
vocabulary in `scope.py`, across title and cleaned description. Clear marketing/HR/sales/social
roles without STEM evidence are rejected; an unestablished domain is retained for review.
The word `it` is not in the case-insensitive STEM vocabulary. `It` in prose is a pronoun, not
evidence of a technical role. `IT` requires an explicit title context such as `IT Intern`,
`IT Support` or `IT Working Student`; the full phrase `information technology` is also recognized.
Bare `IT`/`it` in a description leaves the domain unresolved. This is a finite vocabulary, not
general natural-language understanding of every abbreviation or job description.

Scope is checked again against the validated title, description and location. A hook that turns
a candidate into a senior/non-European role results in rejection before any persistence, even
inactive. Final ambiguity produces a review issue. The dedupe callback must be read-only;
mutating any validated field fails with `dedupe_mutated_record` before persistence.

European countries/aliases are matched on word boundaries, fixing matches such as `uk` inside
Milwaukee. The original country list, including transcontinental Russia/Turkey, is retained and
EU/EEA/Europe labels are recognized. Clearly non-European countries/US codes and explicit Europe
exclusions are rejected. Mixed European/non-European locations need review. A missing country,
city-only location or bare Remote/work-from-home is ambiguous: work arrangement is not evidence
of European employment eligibility. The non-European list is finite; unknown locations go to
review rather than a guessed country. There is no geocoding, visa or citizenship inference.

`ScopeDecision.accepted` means a clear scope match; `requires_review` distinguishes ambiguity
from rejection. Both accepted and review records with valid official URLs can be persisted,
but every new row is inactive. A missing URL or identity conflict is held only as a safe review
issue because the unchanged database requires a unique URL. No source is automatically published.
Changes or new review flags deactivate previously active rows; an unchanged clean replay preserves
an existing publication decision. Explicit input attempts to set `is_active=True` fail validation.
An identified duplicate that introduces review requirements also revokes publication without
merging its fields. A later clean replay does not reactivate a held row; an explicit publication
decision remains necessary. Conflicting identities that cannot safely identify one row stay in
the report and are not arbitrarily merged or assigned to a database row.

### Identity priority and conflicting identities

`dedupe.py` supplies a fresh in-memory index for each runner invocation:

1. Exact `(source, source_id)` when an explicit provider ID exists.
2. Canonical official URL.
3. Conservative exact fingerprint of organization + title + location + UTC deadline + type.

Never title alone or fuzzy similarity. Fingerprints require all four facts, no explicit provider
IDs on either record and no embedded job IDs/SPA fragments in the URLs. Unknown query keys also
disable weak fingerprint matching; only `lang`, `language`, `locale` selectors may differ.
Recognized job/position/requisition/posting/opening/vacancy paths disable this fallback as well.
The fingerprint also includes the URL scheme, authority and exact path. Any difference in these
is a distinct URL identity: UUIDs, numeric IDs and opaque slugs are protected in every path
layout, without provider-specific exceptions. Only language query variants of the same address
can use this fallback. Tracking-only variants still match at the earlier canonical-URL stage.
This deliberately prefers retaining possible duplicates over losing distinct postings.
Matching uses normalized case/whitespace for descriptive fields, not guessed employer/city aliases.
Two different explicit
IDs remain separate even with identical descriptive facts. Provider IDs are opaque: internal
spaces, tabs and case are preserved; only outer whitespace is trimmed, matching A14.
Different explicit IDs from the same
provider sharing one URL, ID/URL pointing to different rows, conflicting shared-URL role text,
multiple weak matches, or contradictory URLs for one ID in a single batch produce `identity_conflict`.
They are held for review rather than arbitrarily merged (the first processed candidate is inactive).
A later run can legitimately update the URL for the same provider ID if no other row owns it.

Same-URL cross-provider matches and weak fingerprint matches do not overwrite the original owner's
opportunity fields, source or UUID; a mandatory review can only revoke publication and update its
timestamp. A missing provider ID is stored as deterministic `urlhash:<sha256>` using
the canonical URL; a later provider ID can replace that generated ID only on an exact same-source
URL match, preserving the UUID/application references. Explicit incoming IDs resembling generated
hashes are still treated as explicit IDs; stored generated IDs are recognized by equality with
the hash of that row's URL, not merely by their prefix.

The store preloads identity metadata once per source, not full descriptions per record. This is a
bounded-batch implementation with O(catalogue size) identity memory; large catalogues may need
an indexed canonical-URL strategy later, requiring separate schema/performance review.
Each write uses a savepoint: a rejected insert cannot roll back earlier successful records.
Source commits remain A15 transaction boundaries; a failed source commit rolls back that source,
corrects success counters and does not suppress later sources. Partial generator failures retain
already yielded valid records and mark the source failed. C3 does not add HTTP retry policies.

### Reports for C5/C8

Existing counters remain: fetched, accepted, created, updated, duplicates, rejected, failed,
would_create/would_update; `review_required` is additive and counts each reviewed input once.
`accepted` counts records admitted by initial scope (including review) before validation;
a final scope rejection removes that admission and increments rejected instead. A normalizer
failure occurs before this stage. For A15 compatibility `updated` counts matched
same-source upserts, including no-ops, while timestamps change only for actual data/publication
changes. `duplicates` covers within-batch, weak or cross-source duplicates, not extra database rows.

`IngestionReport.issues` and `to_dict()` add structured diagnostics. Each issue contains source,
record_ref, stage, code, message and outcome. `record_ref(source, identity)` is a stable SHA-256
reference using registered source plus original source_id, original source_url, or `row:N` if
identity cannot be parsed. Consumers can link it to their input without logging a credential URL,
full payload, title or raw exception message. Unsafe source labels are hashed as well.

`report.review_records()` / `to_dict()["review_records"]` identify mandatory review candidates
separately from ordinary inactive rows. Each entry contains source, record_ref, reason codes,
the matched `opportunity_id` UUID when available and `persistence`: `persisted`, `not_persisted`,
`dry_run`, or `rolled_back`. Only successful source commits retain a persisted hold; failed
commits clear the binding and report rollback. Missing URLs and unresolved identity conflicts
have no invented UUID. An ordinary inactive candidate does not appear in this review queue.

The database still has only `is_active`; SQL/API consumers cannot recover the reason for
inactivity from that boolean alone. **Retain the exported structured report** as the C3/C5/C8
review evidence and join persisted entries by opportunity UUID. C3 does not add a review-status
column or conceal metadata in domain fields. A database-native review queue would require a
separately reviewed schema/API change; it is not silently introduced here.

Use `report.export_json(path)` to retain the complete local report, including `review_records`,
without accessing Supabase. The parent directory must exist; choose a different filename for
each run. The method uses exclusive file creation: an existing path raises `FileExistsError`
instead of overwriting previous review evidence. Files are UTF-8 JSON snapshots, readable with
`json.loads(path.read_text(encoding="utf-8"))`. The write is not transactional with the database:
an export failure must be surfaced and retried with a new path; do not discard the report object.

```python
report.export_json("ingestion-report-run-001.json")
```

| Codes | Outcome |
| --- | --- |
| `not_student_role`, `not_stem`, `outside_europe` | rejected |
| `scope_ambiguous` | review; inactive if persisted |
| `deadline_unresolved`, `degree_level_unresolved`, `study_year_unresolved` | review; unknown field stays None |
| `deadline_from_description` | warning only; the feed had no deadline field, so the date the description states explicitly ("Applications close on 20.12.2026") was used |
| `review_required` | review flag supplied by a hook without more specific notices |
| `missing_official_url`, `identity_conflict`, `persistence_conflict` | review; no unsafe merge/insert |
| `invalid_<field>`, `invalid_raw_<field>`, `source_mismatch`, `invalid_record` | failed validation |
| `duplicate_provider_id`, `duplicate_url`, `duplicate_fingerprint`, `duplicate_callback`, `duplicate_stored_identity` | duplicate |
| `normalize_failed`, `scope_failed`, `validate_failed`, `dedupe_failed`, `persistence_failed`, `invalid_store_result` | failed processing |
| `dedupe_mutated_record` | failed; callback attempted to change validated fields |
| `fetch_failed` | source failed; already yielded rows can still commit |
| `source_commit_failed` | source changes rolled back; affected writes count failed |

Raw parse/normalization/validation/dedupe/persistence failures are isolated per record. The report
contains controlled explanations, never raw Pydantic inputs or database exception details. Fetch
failures are source-level events, not fabricated counts of unseen records. Report consumers must
retain the report for review; C3 adds no review table or storage service. Custom adapters that
silently discard records before emitting them cannot be counted by the runner.

### Integration and local verification

```python
from opportunity_api.ingestion.persistence import OpportunityStore
from opportunity_api.ingestion.runner import IngestionRunner
from opportunity_api.ingestion.registry import build_registry

runner = IngestionRunner(OpportunityStore(session), dry_run=True)
report = runner.run(build_registry().resolve())
print(report.render())
summary = report.to_dict()
```

The signatures remain `normalizer(RawOpportunity) -> dict/NormalizedOpportunity`,
`validate(object) -> NormalizedOpportunity`, and `dedupe(NormalizedOpportunity) -> bool`.
Injected stages may extend the defaults but cannot bypass final model validation. The default
within-run deduplicator is still enforced; stateful custom callbacks own their reset policy.
Dry runs execute cleanup, scope, validation, deduplication and read-only classification without
inserts/updates/commit. Smoke fixtures explicitly construct an in-memory SQLite engine.

From `apps/api`:

```powershell
uv sync --locked --all-extras
uv run ruff check .
uv run pytest
uv run python -m opportunity_api.ingestion.smoke
```

The full pytest invocation enforces the project's 80% coverage threshold. Focused tests can run
with `--no-cov`, but do not replace the full coverage check. Tests use only fixtures and temporary
SQLite databases. C5 integration tests exercise the real C4 parsers using saved JSON responses,
without live HTTP or hosted database calls. No schema migration or public API change is needed.

## C8 scheduler and conservative freshness

`scheduled-ingestion.yml` runs fixture-only smoke separately from configured live
sources. It is scheduled **once a day at 05:00 UTC** (every 10 minutes until
Dec 2026; daily as C8 asked, to stay within Supabase egress; GitHub runs schedules best-effort, on
the default branch after release; a busy hour can delay or skip a slot). A full run
over ~170 sources takes under 2 minutes locally: hosts download in parallel (one
worker per host, so per-host spacing and robots rules are unchanged) and each finished
source is written while slower hosts are still downloading. `concurrency` queues
rather than overlaps runs. Manual dispatch defaults to dry-run.

Because GitHub's schedule rarely fires for this repository, Supabase also starts the
workflow: migration `20261124100000_ingestion_dispatch_cron.sql` schedules the
`dispatch-ingestion` `pg_cron` job (daily at 05:00 UTC since
`20261206130000_ingestion_dispatch_daily.sql`, `mode=apply` on `main`) through
`pg_net`. Its token lives only in Vault as `github_dispatch_token`: a fine-grained
token with **Actions: read and write** on this repository alone. Without the secret
the job sends nothing. Check results in `net._http_response` (204 = dispatched); to
stop it, `select cron.unschedule('dispatch-ingestion');` or set `INGESTION_ENABLED=false`.
The live job runs only on main/develop when `INGESTION_ENABLED=true`; it uses the
`ingestion-production` environment and its `INGESTION_DATABASE_URL` secret. No
credentials belong in provider JSON, workflow arguments, artifacts or logs.

Before enabling, Maria/Dalia must review/apply the freshness migration, approve
the exact database target, set the environment's review/access controls and secret,
review a manual dry-run report, and resolve outstanding C6/C7 source integration.
This commit prepares existing ATS operation; it does not pretend C6/C7 are merged.
The scheduled job passes `--publish`: in-scope postings (student role, STEM, Europe or
unrestricted remote) that need no review go live immediately; ambiguous postings stay
inactive for review. Without `--publish` the CLI keeps the inactive review policy.
Scope recognises European countries (also in local languages, e.g. Deutschland,
Nederland) and major European cities; Arbeitnow postings are European by source.
Obvious non-European places (US state codes, major US/Asian cities) are rejected
rather than queued for review. Business-function titles (marketing, sales, legal,
HR, finance, content...) are not STEM unless the title itself is technical. With
`--publish`, a live posting that the current rules reject is hidden again.
`--allow-partial` keeps healthy sources' writes when individual boards fail, and fails
when every source fails. The scheduled job then runs the summary with
`--fail-on-source-problems`: any failed source or health warning (`source_zero`,
`source_volume_drop`, ...) turns the job red, with one annotation per problem. Before
the launch data review a broken board (Cursor) stayed green for 5 days. A board that has
listed nothing for 7 days (`DORMANT_AFTER_DAYS` in `freshness.py`) is reported as
`source_dormant`, a note that keeps the job green: it has stopped publishing there
(Spotify's Lever listing, December 2026) rather than had an outage. Its stored postings
are left alone, and a source that fails to fetch is still red.

The same commands are used locally and in Actions (from `apps/api`):

```sh
uv run python -m opportunity_api.ingestion.cli --dry-run --freshness --fail-on-anomaly --report report-preview-001.json
# Persistence requires a separately approved target. Never reset the shared DB.
uv run python -m opportunity_api.ingestion.cli --apply --allow-hosted --freshness --fail-on-anomaly --report report-apply-001.json
uv run python -m opportunity_api.ingestion.summary report-apply-001.json
```

Reports use exclusive output paths. Actions retains JSON artifacts for 3 days and
writes a count/health summary even after a partial failure. Source health notices
make the job fail with `--fail-on-anomaly`, after healthy-source writes have been
retained; failures are explicit rather than silently hiding partial operation.
The existing public HTTP client retries temporary errors at most twice, with
bounded backoff/Retry-After, response size, timeouts and per-host request spacing.
Parser failures are not retried indefinitely. Sources remain isolated by company.

Freshness behavior:

- `last_seen_at` records positive source evidence, including canonical rows still
  observed in records rejected by current scope rules. It is never backfilled.
- `missing_runs` advances once per healthy complete UTC-day snapshot for that
  source. Empty feeds, parse/fetch failures and a drop below 20% of a prior healthy
  volume (baseline >=10) never count as missing. Prior positive baselines survive
  outages. Three healthy missing snapshots inactivate with `source_missing`.
- Known past deadlines inactivate with `deadline_expired`; null deadlines remain
  unknown. These reasons record the inactivation event. Returning rows reset
  missing counts; with `--publish` a returning `source_missing` row goes live again,
  an expired one never does. Without `--publish` reactivation requires review.
- No opportunity is deleted. Dry-run predicts freshness effects without writes.
  Source baselines are server-only and RLS/grants deny browser access.
- New high rejection (>95%) or duplicate (>80%) ratios at volume >=20 are flagged;
  an established baseline must worsen by >20 percentage points to alert again.
- Reports count seen/missing/freshness inactivation, duplicates/rejections/failures
  and missing critical fields. They explicitly say official links were **not**
  checked. A broken link needs a separate audit/review, never blind deletion.

To disable a provider, change its boolean in `providers.json`; to disable one
company, set `enabled:false` in `employers.json`. Disabled companies do not consume
missing-run allowances. To stop all scheduled writes, set `INGESTION_ENABLED=false`.
After a parser/source fix, inspect the retained report, rerun a fresh dry-run with a
new report filename, then reprocess only the approved provider/company configuration.
The CLI never creates schema; it only reactivates returning rows with `--publish`.

### Partial feeds and official coverage (added after the launch data review)

Two rules came out of the launch data review
(`docs/audits/2026-12-05-launch-data-qa.md`):

- **A partial feed cannot prove that a posting closed.** Some feeds only show a
  window of what is live. Arbeitnow is one: in the review, 48 of 55 postings
  missing from its feed were still open. An adapter marks this with
  `complete_listing = False`. For such a source, a posting missing from the
  feed is never counted as missing, and the report gets one `partial_listing`
  info note per run. Deadlines and scope rules still hide postings as usual.
- **The company's own job board wins.** If an Arbeitnow posting belongs to a
  company that is enabled in `employers.json` with its own ATS feed, the
  Arbeitnow copy is skipped with `covered_by_official_source`, and copies
  already stored are hidden by the next freshness check. The company is matched
  by name (`ingestion/official_coverage.py`).
- **A daily page check closes what the feed cannot.** Once a day
  (`.github/workflows/arbeitnow-link-check.yml`, 06:15 UTC, started by the
  `dispatch-link-check` `pg_cron` job) `ingestion/link_check.py`
  opens the page of up to 100 active Arbeitnow postings, least recently checked
  first (`link_checked_at`), including ones the feed still lists: the feed can list
  a posting whose page is already closed. HTTP 410 hides the posting
  (`inactive_reason = page_gone`), which a later feed sighting does not republish;
  200, 403, 429, 5xx and timeouts change nothing. Manual run: `uv run python -m opportunity_api.ingestion.link_check --dry-run`.

### Keeping database reads small (egress)

Everything ingestion reads from the hosted database counts as Supabase egress.
Descriptions are about 95% of a row's size, so a run reads them only where it
needs them:

- The catalogue snapshot loads every row **without** its description, plus one
  query with the descriptions of live postings (updates compare all fields).
- Freshness reads a source's rows without descriptions; the scope re-check of
  live rows reuses the descriptions already loaded.
- A hidden posting that returns to its feed loads its own description once.
- A dry run reads no descriptions at all.

A run therefore makes the same three snapshot reads however large the catalogue
gets, and hidden postings (most of the table over time) cost almost nothing.
`tests/test_ingestion_egress.py` keeps it that way. How often the job runs is
the other half of the egress budget.

## C7: AI help for messy postings

### In one paragraph

Most job postings come with tidy fields: a deadline, a degree, a city. Our normal
parser reads those. It also reads a deadline the description states plainly
("Application deadline: January 15, 2027"), but only with a year, right after an
application-deadline phrase, and only if no second date makes it unclear
(`normalize.deadline_in_text`). Some postings only mention these things in the
middle of a long description, for example *"Please send us your CV before 15
January 2027."* C7 asks a local AI model (Ollama, through the A11 service) to find those
sentences. The program then checks every answer and only keeps the ones it can
prove from the posting. Kept answers go into the ingestion report as suggestions
for a human reviewer (C9). They are **never** written into the database.

### What happens, step by step

1. **The normal parser runs first.** If it already found a value, C7 does not
   touch that field. A value from the source always wins.
2. **The text is cleaned.** HTML tags, scripts and styles are removed. Anything
   after an "Example application" heading or an "only an example" note is cut
   off. E-mail addresses, links, international phone numbers, long random
   strings and things like `password: ...` are replaced by `[removed]`.
3. **C7 looks for gaps.** A field is a gap when it is empty *and* at least one
   sentence clearly talks about it: "deadline" or "apply before" for a deadline,
   "Master's" or "Master students" for a degree (a plain "Master Git" does not
   count), "2nd year" or "year of study" for a year of study, and so on. If there
   are no gaps, the model is not called at all.
4. **The model gets only those sentences**, never the whole page: at most 3 per
   field and at most 12 in total, so one field that is mentioned many times
   cannot push the others out. A field is only asked for if at least one of its
   sentences fits in those 12. The model must fill only the gap fields and copy
   the exact sentence it used. While the model is being called anyway, it is
   also given the sentences that name skills (if there is room), and asked for
   those.
5. **Every answer is checked.** The quote is split at ";" and at full stops,
   and only the parts that talk about the field count:
   - the copied sentence must be one of the sentences we sent;
   - at least one part must be about that field;
   - none of those parts may be negated ("No deadline has been set",
     "A master's degree is not required");
   - phrases like "preferred" or "nice to have" do not count as requirements;
   - the value must be exactly what those parts say. A deadline date has to sit
     next to the deadline words, not in "the internship starts on ...". A year of
     study has to be written as one ("2nd year", "year 2"), not as a duration
     ("runs for 2 years"). Every proposed skill has to be written in the quote;
   - the value must pass the same C3 rules as every other record.
6. **The result goes into the report.** Accepted answers become
   `ai_review_proposal`. Refused answers become `ai_rejected_proposal` with a
   short reason. Nothing is written to the opportunity row.

Fields C7 can suggest: `deadline`, `degree_level`, `study_year`, `location`
and `skills`. Work model, schedule and subject area are not on this list,
because the matching engine already reads them from the text by itself
(`matching/filters.py`).

### Who reaches C7

Only postings that came from an official source (an employer's own ATS board or
a verified career page) and that passed scope and C3 validation. Postings from
job aggregators, rejected postings and duplicates are skipped.

### When the model is missing or broken

C7 never stops an ingestion run.

| Situation | What you see in the report | What the run does |
|---|---|---|
| No model configured | `ai_unconfigured` | carries on without C7 |
| Model offline or too slow | `ai_unavailable`, then `ai_skipped_unavailable` for the rest | stops calling the model for this run, carries on |
| Model answers with broken JSON or wrong types | `ai_invalid_output` | tries again on the next posting |
| More than 8 postings need help | `ai_budget_exhausted` | skips the rest, carries on |

These notes are marked `info`. They never change the exit code or the health
of a source.

### Reading the report

Open the JSON report and look at `issues` with `"stage": "ai_extract"`. A
suggestion looks like this:

```json
{
  "stage": "ai_extract",
  "code": "ai_review_proposal",
  "opportunity_id": "3f6c...",
  "persistence": "persisted",
  "evidence": {
    "field": "deadline",
    "method": "ollama",
    "status": "proposed",
    "quote": "Please submit your application before 15 January 2027.",
    "value": "2027-01-15",
    "reason": null
  }
}
```

- `method: "ollama"` marks the value as coming from the model, not from the
  source. Values from the source never have an `evidence` block.
- `opportunity_id` and `persistence` tell you which saved row the suggestion
  belongs to (`dry_run` and `rolled_back` mean the row was not saved).
- For a refused answer, `quote` and `value` stay empty on purpose, so text the
  model may have made up never ends up in the report. `reason` is one of:

| Reason | Meaning |
|---|---|
| `quote_not_in_posting` | the model "quoted" a sentence we did not send it |
| `quote_is_not_about_this_field` | the sentence talks about something else (e.g. a start date, or work experience) |
| `negated` | the sentence says the opposite, e.g. "is not required" or "no deadline" |
| `value_not_in_quote` | the value does not match what the sentence says |
| `impossible_date` | the date does not exist, e.g. 31 February |
| `only_a_preference` | the sentence says "preferred", "nice to have" and similar |
| `failed_c3_validation` | the value breaks a C3 rule |
| `not_requested` | the model answered a field we did not ask about; the source value stays |

### Try it by hand on one posting

All commands run from `apps/api`. Nothing is saved to any database.

**Without a model.** The repository has a sample posting and two saved model
answers: one correct, one full of mistakes. They let you see the checks work
without installing anything:

```bash
uv run python -m opportunity_api.ingestion.ai_extract tests/fixtures/ai_extraction/messy_posting.html --model-answer tests/fixtures/ai_extraction/good_answer.json
```

```bash
uv run python -m opportunity_api.ingestion.ai_extract tests/fixtures/ai_extraction/messy_posting.html --model-answer tests/fixtures/ai_extraction/bad_answer.json
```

The output shows the fields C7 asks for (`fields_asked_for`), the exact
sentences the model would receive (`sentences_sent_to_the_model`), and the result
for each field. With `good_answer.json` every
field is `proposed`. With `bad_answer.json` every field is `rejected` with a
reason. Try editing either JSON file (change a date, add a skill that is not in
the posting) and run the command again.

**With a real model.** Install [Ollama](https://ollama.com), then:

```bash
ollama pull qwen2.5:7b
```

```bash
APP_OLLAMA_URL=http://127.0.0.1:11434 APP_OLLAMA_EXTRACT_MODEL=qwen2.5:7b uv run python -m opportunity_api.ingestion.ai_extract tests/fixtures/ai_extraction/messy_posting.html
```

You can point the command at any saved job page (`.html` or `.txt`).

### Run it as part of an ingestion preview

C7 is off unless you pass `--ai-extraction`. The scheduled ingestion does not
pass it. Use a local SQLite copy of the catalogue for previews:

```bash
APP_OLLAMA_URL=http://127.0.0.1:11434 \
APP_OLLAMA_EXTRACT_MODEL=qwen2.5:7b \
APP_OLLAMA_TIMEOUT=10 \
DATABASE_URL=sqlite:////absolute/path/to/local-catalogue.sqlite \
uv run --locked --python 3.13 python -m opportunity_api.ingestion.cli \
  --dry-run --ai-extraction --report /tmp/ingestion-c7-001.json
```

### Automated tests

```bash
uv run pytest tests/test_ingestion_ai_extract.py --no-cov
```

`--no-cov` matters when you run only this file. The project asks for 80%
coverage of the *whole* backend, and one test file alone only exercises about
40% of it, so without the flag pytest prints "FAIL Required test coverage"
even though every test passed. The coverage rule is checked by the full run
(`uv run pytest` with no file name), which CI uses.

The tests never call a real model. They cover correct answers, invented quotes,
wrong dates, negated sentences, durations mistaken for study years, "master" used
as a verb, private details being removed, preferences, the source-wins rule, the
model being offline during a full C5/C8 run, and the hand-testing command.

### Known limits

- Suggestions stay in the report. Saving them into the database would need a
  column that records where each value came from, and an agreement with the
  backend owner on how eligibility (A9) should treat such values.
- Skills are suggested as "named in the posting". The posting may not say
  whether a skill is required or only nice to have.
- The checks understand English wording and the date formats `2027-01-15`,
  `15 January 2027` and `January 15, 2027`. Postings in other languages get no
  suggestions, which is the safe outcome.
- The negation check is deliberately strict. A sentence such as "No experience
  needed, we use Python and Git" is refused for skills even though it does name
  them. Losing a suggestion is better than suggesting something false.
