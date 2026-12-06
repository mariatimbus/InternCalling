-- M2: ingestion runs once a day (05:00 UTC) instead of every 10 minutes, as C8 asked.
-- Every run reads the catalogue snapshot, and the project is over its egress quota.
-- Freshness counts at most one missing day per day, so nothing is lost.
DO $migration$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    RAISE NOTICE 'pg_cron unavailable; nothing to reschedule';
    RETURN;
  END IF;
  PERFORM cron.alter_job(jobid, schedule := '0 5 * * *')
  FROM cron.job
  WHERE jobname = 'dispatch-ingestion';
END
$migration$;
