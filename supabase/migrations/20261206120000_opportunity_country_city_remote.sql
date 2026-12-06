-- D1: one country (ISO 3166-1 alpha-2), city and remote flag per posting, derived from
-- the location text at ingestion (ingestion/countries.py). Unknown stays NULL; several
-- countries in one posting also give NULL. Existing rows are filled by
-- `python -m opportunity_api.ingestion.locations --apply` after this migration.
ALTER TABLE public.opportunities
  ADD COLUMN country char(2) CHECK (country ~ '^[A-Z]{2}$'),
  ADD COLUMN city varchar(100),
  ADD COLUMN is_remote boolean NOT NULL DEFAULT false;
CREATE INDEX ix_opportunities_active_country ON public.opportunities (country) WHERE is_active;
