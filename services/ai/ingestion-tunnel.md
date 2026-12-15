# Ingestion translation through the protected local Ollama tunnel

The ingestion job and the Vercel API have separate environment settings. Updating
one does not update the other. The gateway in `scripts/ai/ollama_gateway.py` allows
authenticated GET `/api/tags`, POST `/api/generate` and POST `/api/chat`, only for
the configured `qwen3.5:4b` model and non-streaming requests. Other paths (including
model-management endpoints), models and streaming requests are rejected.

The translator calls `/api/chat` with thinking disabled and uses `TRANSLATE_MODEL`.
The workflow now passes the GitHub environment variable into the translation step.
The gateway keeps the same token, hostname and generation support used by Vercel.
Chat requests have a 280-second upstream timeout, below the translator's 300-second
client timeout; generation keeps its existing 50-second timeout.

## Local gateway

Keep Ollama running with `qwen3.5:4b` installed. Start the gateway and tunnel in
separate terminals from a checkout containing these scripts:

```sh
python3 scripts/ai/ollama_gateway.py --token-file /path/to/private/token-file
cloudflared tunnel --url http://127.0.0.1:18765 --no-autoupdate
```

The token file must be mode 600 with a random token of at least 32 characters.
Do not tunnel raw Ollama, put the token in command-line arguments, commit it, or
place it in frontend variables. Only one inference request runs at a time; requests
while busy return 429. Keep the computer, gateway and tunnel awake during the run.
The temporary tunnel hostname changes when cloudflared restarts. Update both the
GitHub environment secret and Vercel server configuration when that happens.

## GitHub configuration

Repository: `mariatimbus/InternCalling`; environment: `ingestion-production`.

| Kind | Name | Value |
| --- | --- | --- |
| Secret | OLLAMA_API_URL | the HTTPS tunnel origin, without `/v1` |
| Secret | OLLAMA_API_KEY | the private gateway token |
| Variable | TRANSLATE_MODEL | qwen3.5:4b |

These are configured separately from Vercel, using stdin or the GitHub UI for the
secret values. This change adds no secrets or dependencies to source control.

## Check without accessing the catalog

With the three values loaded into the process environment, run from apps/api:

```sh
uv run python -m opportunity_api.ingestion.translate --check-model
```

This sends a short synthetic German text through the exact translation function,
including auth, model selection, chat response parsing and completeness validation.
It does not read or write the database. Bad auth, an unreachable endpoint, a missing
model or an invalid translation returns a failing exit code and a generic error.

On GitHub Actions, dispatch `scheduled-ingestion.yml` with `mode=model-check` and
the task branch containing this change. This runs the fixture smoke and model check,
skipping catalog ingestion, quality-report processing and report upload. The model
check must succeed; ordinary apply runs keep translation optional and original text
visible on failure.

Daily schedules execute the workflow from the default branch. The model variable
and preflight changes must go through review into develop and the authorized release
to main before the daily schedule picks them up. Do not claim a local or model-only
test translated production opportunities. Live apply remains a separately authorized
database-writing action.

## Verification recorded for this change

- Backend suite: 1593 passed, 5 skipped; coverage 94%. The sandboxed attempt
  stalled and was stopped; the completed run outside the sandbox passed.
- Gateway HTTP suite: 9 passed. Backend and gateway ruff checks passed.
- Ingestion fixture smoke: SMOKE OK, no writes. Workflow YAML and bash syntax passed.
- Real synthetic translation through the public HTTPS tunnel passed using the
  ingestion code and qwen3.5:4b, without accessing the database.
- Public gateway rejected missing auth (401), a different model (400), and model
  administration (404); existing structured generation remained available.
- Publishing secrets was initially rejected by automatic approval review. After
  explicit user authorization for ingestion-production, OLLAMA_API_URL and
  OLLAMA_API_KEY were updated and TRANSLATE_MODEL=qwen3.5:4b was configured.
- Daily schedule activation still requires the reviewed workflow change to reach
  the default branch. The current task does not authorize a catalog-writing apply run.
