-- LinkedIn and GitHub links saved in Supabase user metadata are copied into the profile
-- columns (migration 20261215120000). All fixtures roll back.
BEGIN;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
 ('d1000000-0000-4000-8000-000000000001', 'links-a@example.invalid',
  '{"profile_linkedin_url":" https://www.linkedin.com/in/ana-example/?trk=public ","profile_github_url":"https://www.github.com/ana-example/"}'),
 ('d1000000-0000-4000-8000-000000000002', 'links-b@example.invalid',
  '{"profile_linkedin_url":"https://linkedin.com/in/bob-example","profile_github_url":"https://github.com/bob-example/a-repository"}'),
 ('d1000000-0000-4000-8000-000000000003', 'links-c@example.invalid',
  '{"profile_linkedin_url":"javascript:alert(1)//linkedin.com/in/x","profile_github_url":"http://github.com/carol-example"}'),
 ('d1000000-0000-4000-8000-000000000004', 'links-d@example.invalid', '{"full_name":"No links"}'),
 ('d1000000-0000-4000-8000-000000000005', 'links-e@example.invalid',
  '{"profile_linkedin_url":"https://www.linkedin.com/in/old-example","profile_github_url":"https://github.com/old-example"}');
-- E already saved links through the API: those win.
UPDATE public.profiles SET linkedin_url = 'https://www.linkedin.com/in/new-example', github_url = NULL
 WHERE user_id = 'd1000000-0000-4000-8000-000000000005';

DO $$
DECLARE copied integer;
BEGIN
 copied := private.copy_profile_links_from_metadata();
 IF copied <> 3 THEN RAISE EXCEPTION 'Expected 3 profiles with copied links, got %', copied; END IF;

 IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = 'd1000000-0000-4000-8000-000000000001'
   AND linkedin_url = 'https://www.linkedin.com/in/ana-example/' AND github_url = 'https://github.com/ana-example')
 THEN RAISE EXCEPTION 'Links not normalized as the API stores them'; END IF;

 IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = 'd1000000-0000-4000-8000-000000000002'
   AND linkedin_url = 'https://linkedin.com/in/bob-example' AND github_url IS NULL)
 THEN RAISE EXCEPTION 'A repository link was copied as a GitHub profile'; END IF;

 IF EXISTS (SELECT 1 FROM public.profiles WHERE user_id IN ('d1000000-0000-4000-8000-000000000003',
   'd1000000-0000-4000-8000-000000000004') AND (linkedin_url IS NOT NULL OR github_url IS NOT NULL))
 THEN RAISE EXCEPTION 'An unsafe or missing link was copied'; END IF;

 IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = 'd1000000-0000-4000-8000-000000000005'
   AND linkedin_url = 'https://www.linkedin.com/in/new-example' AND github_url = 'https://github.com/old-example')
 THEN RAISE EXCEPTION 'A link saved through the API was overwritten, or an empty one not filled'; END IF;

 IF private.copy_profile_links_from_metadata() <> 0 THEN RAISE EXCEPTION 'A repeated run changed rows'; END IF;

 IF (SELECT raw_user_meta_data ->> 'profile_github_url' FROM auth.users
   WHERE id = 'd1000000-0000-4000-8000-000000000001') <> 'https://www.github.com/ana-example/'
 THEN RAISE EXCEPTION 'The metadata was changed'; END IF;
END $$;

-- Clients can never run the copy.
DO $$ BEGIN
 IF has_function_privilege('authenticated', 'private.copy_profile_links_from_metadata()', 'EXECUTE')
 OR has_function_privilege('anon', 'private.copy_profile_links_from_metadata()', 'EXECUTE')
 THEN RAISE EXCEPTION 'Clients may run the link copy'; END IF;
END $$;
ROLLBACK;
