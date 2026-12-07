-- The student would move abroad for an internship: a posting outside their city or
-- chosen locations then counts as a location they accept. Existing owner-only RLS
-- policies and grants on profiles apply to the new column.
ALTER TABLE public.profiles
    ADD COLUMN open_to_relocation boolean NOT NULL DEFAULT false;
