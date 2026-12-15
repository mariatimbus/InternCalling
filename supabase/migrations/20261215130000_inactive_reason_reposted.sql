-- reposted: an aggregator (Arbeitnow) posting hidden because the employer posted the
-- same job again under a new id: same company, title, place and description length,
-- both live at once (OctoGate "Werkstudent IT-System-Management", Dec 2026). The newest
-- copy stays live; the older row, its applications and history are kept, only hidden.
-- The daily ingestion job sets it (ingestion/reposts.py).
ALTER TABLE public.opportunities
  DROP CONSTRAINT opportunities_inactive_reason_check;
ALTER TABLE public.opportunities
  ADD CONSTRAINT opportunities_inactive_reason_check
  CHECK (inactive_reason IN (
    'deadline_expired', 'source_missing', 'official_closed', 'page_gone', 'official_copy',
    'reposted'
  ));
