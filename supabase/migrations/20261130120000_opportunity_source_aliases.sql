-- Every external identity that points at an opportunity (C6 provenance).
-- opportunities(source, source_id) stays the owning source. This table also keeps
-- the other feeds that published the same posting, so ownership can move to the
-- official source without losing an aggregator's key, and a later replay of that
-- feed still finds the same row instead of inserting a duplicate.
-- Server-only, like ingestion_source_state: browser roles can neither read nor write it.
CREATE TABLE public.opportunity_source_aliases (
  source varchar(100) NOT NULL,
  source_id varchar(255) NOT NULL,
  -- RESTRICT: opportunities are never deleted, and an identity must not dangle.
  opportunity_id uuid NOT NULL REFERENCES public.opportunities(id) ON DELETE RESTRICT,
  source_url varchar(512),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  -- Set only when the employer's own page was fetched and checked. Never backfilled.
  verified_at timestamptz,
  CONSTRAINT pk_opportunity_source_aliases PRIMARY KEY (source, source_id)
);
CREATE INDEX ix_opportunity_source_aliases_opportunity_id
  ON public.opportunity_source_aliases (opportunity_id);

ALTER TABLE public.opportunity_source_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opportunity_source_aliases FROM anon, authenticated;
GRANT ALL ON public.opportunity_source_aliases TO service_role;

-- Backfill each existing row's own identity with the history we really have:
-- created_at as the first sighting and the C8 last_seen_at. No verification is on record.
INSERT INTO public.opportunity_source_aliases
  (source, source_id, opportunity_id, source_url, first_seen_at, last_seen_at)
SELECT source, source_id, id, url, created_at, last_seen_at
FROM public.opportunities
ON CONFLICT (source, source_id) DO NOTHING;
