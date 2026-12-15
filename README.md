# InternCalling

InternCalling helps Bachelor's and Master's students find internships they can actually
apply to. It collects postings from official employer sources every day, checks each
student's eligibility (degree, study year, location), ranks the postings against the
student's profile and CV, and tracks their applications.

- Live site: https://interncalling.vercel.app
- API documentation (OpenAPI): https://interncalling-api.vercel.app/docs

## How it fits together

```
Browser ──> apps/web (Next.js on Vercel) ──> apps/api (FastAPI on Vercel) ──> Supabase Postgres
                 │                                                              ▲
                 └──── Supabase Auth (sign-up, sign-in) ─────────────────────────┤
                                                                                 │
GitHub Actions, daily 05:00 UTC ──> ingestion (apps/api/.../ingestion) ──────────┘
```

- **Supabase** is the only identity provider and the database. Row Level Security keeps
  each student's data private. Every schema change is a SQL migration in
  `supabase/migrations/`.
- **apps/api** verifies Supabase tokens and holds the business logic: eligibility,
  matching and ranking, CV tools and the ingestion pipeline. Ranking is deterministic
  and works without any AI service.
- **Ingestion** reads public employer job boards (Greenhouse, Lever, SmartRecruiters,
  Ashby), employer career pages and Arbeitnow, then runs every posting through the same steps:
  `normalize → scope → validate → dedupe → persist → report`. Re-running it creates no
  duplicates.

## Team

| Area | Owner |
|---|---|
| Architecture, backend API, security, matching and AI, releases | Maria |
| Frontend and UX (`apps/web`) | Bianca |
| Data: opportunity seed, Supabase schema, ingestion pipeline, data quality | Dalia |

See [CONTRIBUTORS.md](CONTRIBUTORS.md) for Bianca's and Dalia's original work,
with links to the author commits.

## Repository layout

| Path | Contents |
|---|---|
| `apps/web` | Next.js frontend ([README](apps/web/README.md)) |
| `apps/api` | FastAPI backend and the ingestion pipeline ([README](apps/api/README.md)) |
| `apps/api/src/opportunity_api/ingestion` | Ingestion code: sources, normalization, deduplication, persistence |
| `apps/extension` | Chrome extension that fills (never submits) Greenhouse, Lever and Ashby applications ([README](apps/extension/README.md)) |
| `supabase/` | SQL migrations, RLS tests, shared project setup ([README](supabase/README.md)) |
| `database/seeds/` | Reviewed opportunity seed data and its source verification |
| `docs/` | Architecture, API contract, decisions (ADRs), audits |
| `services/`, `packages/` | Documentation only. The ingestion guide is [services/ingestion/README.md](services/ingestion/README.md); the code lives in `apps/api` |
| `database/migrations/` | Legacy Alembic history, superseded by `supabase/migrations/` |

## Requirements

- Python 3.13 and [uv](https://docs.astral.sh/uv/) for the backend
- Node.js 22+ and npm for the frontend
- Access to the team's Supabase project for real data (ask Maria for an invite)

## Quick check (no accounts needed)

Backend tests run on an in-memory SQLite database, and the ingestion smoke test runs the
whole pipeline on fixtures without writing anything:

```bash
cd apps/api
uv sync
uv run pytest                                   # tests, with an 80% coverage gate
uv run ruff check .                             # lint
uv run python -m opportunity_api.ingestion.smoke
```

## Run locally

**Backend**

```bash
cd apps/api
cp .env.example .env      # then set DATABASE_URL and APP_SUPABASE_URL
uv run uvicorn opportunity_api.main:create_app --factory --reload
```

The API listens on http://localhost:8000 (`/docs` lists every endpoint). Without a
`DATABASE_URL` it starts on an empty SQLite file: `/health` answers, but catalogue
endpoints report the database as unavailable.

**Frontend**

```bash
cd apps/web
cp .env.example .env.local   # API origin, Supabase URL and publishable key
npm ci
npm run dev
```

Open http://localhost:3000. To use real data without running the backend, set
`NEXT_PUBLIC_API_BASE_URL` and `API_BASE_URL` to `https://interncalling-api.vercel.app`.
Frontend checks: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

## Ingestion

```bash
cd apps/api
uv run python -m opportunity_api.ingestion.cli --dry-run --report /tmp/preview.json
```

A dry run fetches the live sources and compares them with the catalogue in
`DATABASE_URL`, then writes a report of what it would create, update or reject. It
never writes to the database.

Writing to the hosted database is done by the scheduled GitHub Actions workflows:
ingestion daily at 05:00 UTC, the Arbeitnow link check at 06:15 UTC and job alerts at
07:00 UTC. Sources, flags and safety switches are described in the
[ingestion guide](services/ingestion/README.md) and [ATS connector guide](docs/ingestion-ats.md).

## Further reading

- [Architecture](docs/architecture.md) and [decisions](docs/decisions/)
- [API contract](docs/api.md)
- [Contributing and Git workflow](CONTRIBUTING.md), [agent rules](AGENTS.md)
