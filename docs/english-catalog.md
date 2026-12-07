# English opportunity display

The catalog keeps the employer's original title and description. For postings in German, French or Dutch, API responses show a stored English translation instead. Eligibility, matching (including "posting language" requirements), ingestion and source records keep using the original text.

`catalog_presentation.py` removes internal `#li-*` markers and the known Arbeitnow promotional footer. Ordinary hashtags, work-mode prose and source links remain intact. The frontend uses one formatter for description sections, bullet lists and card previews.

## Where translations live

`opportunities.title_en`, `description_en` and `translated_hash` (migration `20261207110000_opportunity_english_text.sql`). `translated_hash` is the SHA-256 of the cleaned original title and description. When the employer edits the posting the hash stops matching and the original shows until the next translation run; changing an ATS marker or the board's promotional footer does not invalidate it. English postings get the hash with no English text, so later runs skip them.

A local file cache (`.cache/opportunity-translations/` or `APP_OPPORTUNITY_TRANSLATIONS_DIR`) is still read as a fallback for local development.

## How translations are made

`python -m opportunity_api.ingestion.translate` reads active postings, detects the language, and sends non-English ones to an Ollama model (default `qwen2.5:7b`). Only public opportunity text is sent; profiles and documents never are.

- Daily: the scheduled ingestion workflow runs it after persisting, with `--limit 40`, when the `ingestion-production` environment has `OLLAMA_API_URL` (and `OLLAMA_API_KEY` if the server checks one). Without them, or with the model down, the step reports nothing translated and ingestion stays green.
- By hand, against the hosted catalog with local Ollama:

```bash
cd apps/api
uv run python -m opportunity_api.ingestion.translate --dry-run
uv run python -m opportunity_api.ingestion.translate --apply --allow-hosted --ollama-url http://127.0.0.1:11434
```

Options: `--ollama-url` (or `OLLAMA_API_URL`), `--model` (or `TRANSLATE_MODEL`), `--limit` (1–500, default 40). Each row is committed on its own, so a later failure keeps finished translations.

The operation keeps already English titles and the explicit working-student contract type, and rejects incomplete output and altered source links. A failed translation leaves the original showing. Machine translation still needs editorial review against the original for qualifications, contract terms and compensation; the application URL is unchanged and authoritative. The detector covers English, German, French and Dutch; extend it before adding sources in other languages.
