-- Launch data review (Dec 2026): Arbeitnow sent a job title as the company of four
-- Harmattan AI postings, and title-cased the name ("Harmattan Ai") on the others.
-- Ingestion now repairs new and re-seen postings; this fixes the rows already stored,
-- including postings that the partial Arbeitnow feed no longer lists. Idempotent.
UPDATE public.opportunities
SET organization = 'Harmattan AI', updated_at = now()
WHERE source LIKE 'arbeitnow%'
  AND organization IN ('Signal Processing Engineer (RF Processing & Analytics)', 'Harmattan Ai')
  AND description ILIKE '%Harmattan AI%';
