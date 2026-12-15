-- One place for LinkedIn and GitHub: public.profiles.linkedin_url / github_url (added in
-- 20261214120000, validated by the API, owner-only RLS). Until now the web app saved them
-- in Supabase Auth user metadata (profile_linkedin_url / profile_github_url), so the
-- autofill extension and the profile API could not see them. This copies those links
-- into the profile columns, in the form the API stores:
--   LinkedIn: the https linkedin.com link without its query or fragment;
--   GitHub:   https://github.com/<username> (a repository link is not a profile).
-- Only empty columns are filled, so a link saved through the API always wins and a
-- repeated run changes nothing. A link the profile checks would reject is skipped: it
-- stays in the metadata and the student saves it again from the profile form.
-- The metadata is not changed or deleted here.
CREATE OR REPLACE FUNCTION private.copy_profile_links_from_metadata()
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    changed integer;
BEGIN
    WITH source AS (
        SELECT
            u.id,
            substring(
                btrim(u.raw_user_meta_data ->> 'profile_linkedin_url')
                FROM '^(https://(?:[a-z0-9-]+\.)?linkedin\.com/[^?#[:space:]]+)(?:[?#].*)?$'
            ) AS linkedin,
            substring(
                btrim(u.raw_user_meta_data ->> 'profile_github_url')
                FROM '^https://(?:www\.)?github\.com/([A-Za-z0-9][A-Za-z0-9-]{0,38})/?(?:[?#].*)?$'
            ) AS github_user
        FROM auth.users AS u
    )
    UPDATE public.profiles AS p
    SET
        linkedin_url = CASE
            WHEN p.linkedin_url IS NULL AND length(s.linkedin) <= 255 THEN s.linkedin
            ELSE p.linkedin_url
        END,
        github_url = CASE
            WHEN p.github_url IS NULL AND s.github_user IS NOT NULL
                THEN 'https://github.com/' || s.github_user
            ELSE p.github_url
        END
    FROM source AS s
    WHERE p.user_id = s.id
      AND (
          (p.linkedin_url IS NULL AND length(s.linkedin) <= 255)
          OR (p.github_url IS NULL AND s.github_user IS NOT NULL)
      );
    GET DIAGNOSTICS changed = ROW_COUNT;
    RETURN changed;
END;
$$;

REVOKE ALL ON FUNCTION private.copy_profile_links_from_metadata() FROM PUBLIC, anon, authenticated;

SELECT private.copy_profile_links_from_metadata();
