-- official_copy: a hand-curated (C2 seed) posting hidden because the employer's
-- official feed publishes the same job id, e.g. curated "stripe:8130807" and
-- greenhouse.stripe "8130807". The official copy stays live and is re-checked daily;
-- the curated row, its applications and history are kept, only hidden.
-- The daily ingestion job sets it (ingestion/official_coverage.py).
ALTER TABLE public.opportunities
  DROP CONSTRAINT opportunities_inactive_reason_check;
ALTER TABLE public.opportunities
  ADD CONSTRAINT opportunities_inactive_reason_check
  CHECK (inactive_reason IN (
    'deadline_expired', 'source_missing', 'official_closed', 'page_gone', 'official_copy'
  ));
