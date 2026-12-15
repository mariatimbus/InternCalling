-- Contact details and links an application form asks for (phone, LinkedIn, GitHub,
-- website), so the autofill extension can take them from the profile. Agreed with
-- the team on 14 Dec 2026. Additive and nullable: existing profiles stay valid, and
-- the web form decides which fields are required. The API validates and normalizes
-- the values; these checks only keep obviously unsafe values out (links are https
-- only, so a stored link can never be a javascript: URL). Existing owner-only RLS
-- policies and grants on profiles apply to the new columns.
ALTER TABLE public.profiles
    ADD COLUMN phone varchar(32),
    ADD COLUMN linkedin_url varchar(255),
    ADD COLUMN github_url varchar(255),
    ADD COLUMN website_url varchar(255);

ALTER TABLE public.profiles ADD CONSTRAINT profiles_phone_format CHECK (
    phone IS NULL OR phone ~ '^\+?[0-9][0-9 ()./-]{4,30}$'
);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_linkedin_url_https CHECK (
    linkedin_url IS NULL OR linkedin_url ~ '^https://([a-z0-9-]+\.)?linkedin\.com/.+'
);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_github_url_https CHECK (
    github_url IS NULL OR github_url ~ '^https://github\.com/[A-Za-z0-9-]+/?$'
);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_website_url_https CHECK (
    website_url IS NULL OR website_url ~ '^https://[^\s/]+\.[^\s/]+'
);
