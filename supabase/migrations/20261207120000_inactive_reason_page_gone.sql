-- page_gone: the posting's own page answered HTTP 410 (link check). Unlike
-- source_missing, a later sighting in a partial feed does not republish it: the
-- feed can list a posting whose page is already closed.
ALTER TABLE public.opportunities
  DROP CONSTRAINT opportunities_inactive_reason_check;
ALTER TABLE public.opportunities
  ADD CONSTRAINT opportunities_inactive_reason_check
  CHECK (inactive_reason IN ('deadline_expired', 'source_missing', 'official_closed', 'page_gone'));

-- Postings the link check already hid (with source_missing) answered 410; Arbeitnow
-- freshness never hides rows (partial feed), so these are exactly those.
UPDATE public.opportunities
SET inactive_reason = 'page_gone'
WHERE source LIKE 'arbeitnow%'
  AND NOT is_active
  AND inactive_reason = 'source_missing'
  AND link_checked_at IS NOT NULL;
