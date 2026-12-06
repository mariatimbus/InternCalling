-- D3: when the daily link check last opened a posting's page. It rotates the bounded
-- daily batch, so every Arbeitnow posting missing from the feed is eventually checked.
ALTER TABLE public.opportunities ADD COLUMN link_checked_at timestamptz;
