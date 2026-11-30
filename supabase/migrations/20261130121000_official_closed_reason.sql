-- A third reason a posting is hidden: the employer's own page says applications are
-- closed. deadline_expired (stored deadline) and source_missing (healthy full snapshots)
-- keep their meaning. The check was created inline in 20261117140000, so PostgreSQL
-- named it opportunities_inactive_reason_check.
ALTER TABLE public.opportunities
  DROP CONSTRAINT opportunities_inactive_reason_check;
ALTER TABLE public.opportunities
  ADD CONSTRAINT opportunities_inactive_reason_check
  CHECK (inactive_reason IN ('deadline_expired', 'source_missing', 'official_closed'));
