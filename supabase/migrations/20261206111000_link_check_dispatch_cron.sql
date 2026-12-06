-- D3: start the daily Arbeitnow link check from Supabase at 06:15 UTC, like
-- dispatch-ingestion (GitHub's own schedule rarely fires for this repository).
-- Uses the same Vault secret `github_dispatch_token`; without it nothing is sent.
DO $migration$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron')
     OR NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_net')
     OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'vault') THEN
    RAISE NOTICE 'pg_cron, pg_net or Vault unavailable; link check dispatch not scheduled';
    RETURN;
  END IF;
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  CREATE EXTENSION IF NOT EXISTS pg_net;
  -- Same name replaces the job, so replaying the migration is safe.
  PERFORM cron.schedule(
    'dispatch-link-check',
    '15 6 * * *',
    $job$
      SELECT net.http_post(
        url := 'https://api.github.com/repos/mariatimbus/InternCalling/actions/workflows/arbeitnow-link-check.yml/dispatches',
        headers := jsonb_build_object(
          'Authorization', 'Bearer ' || decrypted_secret,
          'Accept', 'application/vnd.github+json',
          'X-GitHub-Api-Version', '2022-11-28',
          'User-Agent', 'interncalling-cron'),
        body := '{"ref":"main","inputs":{"mode":"apply"}}'::jsonb)
      FROM vault.decrypted_secrets
      WHERE name = 'github_dispatch_token'
    $job$
  );
END
$migration$;
