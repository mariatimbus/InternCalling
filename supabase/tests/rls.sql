-- Run only against a development/disposable Supabase project. All fixtures roll back.
BEGIN;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
 ('c1000000-0000-4000-8000-000000000001', 'c1-a@example.invalid', '{"full_name":"Fixture A"}'),
 ('c1000000-0000-4000-8000-000000000002', 'c1-b@example.invalid', '{"full_name":"Fixture B"}');
INSERT INTO public.skills (id, name) VALUES ('c1000000-0000-4000-8000-000000000003', 'C1 fixture skill');
INSERT INTO public.opportunities (id, title, opportunity_type, url, source, source_id) VALUES
 ('c1000000-0000-4000-8000-000000000004', 'C1 fixture', 'internship', 'https://example.invalid/c1-rls', 'c1-test', 'rls');
INSERT INTO public.opportunities (id, title, opportunity_type, url, source, source_id, is_active) VALUES
 ('c1000000-0000-4000-8000-000000000005', 'C1 hidden fixture', 'internship', 'https://example.invalid/c1-hidden', 'c1-test', 'hidden', false);
INSERT INTO public.opportunity_skills VALUES
 ('c1000000-0000-4000-8000-000000000004', 'c1000000-0000-4000-8000-000000000003');
DO $$ BEGIN
 IF (SELECT count(*) FROM public.profiles WHERE user_id IN
 ('c1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000002')) <> 2
 THEN RAISE EXCEPTION 'Auth profile bootstrap failed'; END IF;
 IF (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND rowsecurity
 AND tablename IN ('users','profiles','skills','opportunities','applications','user_skills','opportunity_skills')) <> 7
 THEN RAISE EXCEPTION 'RLS missing'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000001', true);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.users) <> 1 OR (SELECT count(*) FROM public.profiles) <> 1
 THEN RAISE EXCEPTION 'User A isolation failed'; END IF;
 UPDATE public.profiles SET headline = 'Owner edit', study_year = 'third',
 interests = '["AI"]', preferred_tech_domains = '["backend"]',
 preferred_locations = '["Berlin"]', remote_preferred = true WHERE user_id = auth.uid();
 IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = auth.uid()
 AND study_year = 'third' AND interests = '["AI"]'::jsonb
 AND preferred_locations = '["Berlin"]'::jsonb AND remote_preferred)
 THEN RAISE EXCEPTION 'Profile v2 owner persistence failed'; END IF;
 BEGIN
  UPDATE public.profiles SET interests = '[123]' WHERE user_id = auth.uid();
  RAISE EXCEPTION 'Invalid preference value accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE public.profiles SET phone = '+40 700 000 000',
 linkedin_url = 'https://www.linkedin.com/in/owner-example',
 github_url = 'https://github.com/owner-example', website_url = 'https://owner.example.com'
 WHERE user_id = auth.uid();
 IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = auth.uid()
 AND phone = '+40 700 000 000' AND github_url = 'https://github.com/owner-example')
 THEN RAISE EXCEPTION 'Profile contact links owner persistence failed'; END IF;
 BEGIN
  UPDATE public.profiles SET website_url = 'javascript:alert(1)' WHERE user_id = auth.uid();
  RAISE EXCEPTION 'Unsafe profile link accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  UPDATE public.profiles SET phone = 'call me' WHERE user_id = auth.uid();
  RAISE EXCEPTION 'Invalid phone accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO public.applications (user_id, opportunity_id) VALUES
 (auth.uid(), 'c1000000-0000-4000-8000-000000000004');
 INSERT INTO public.user_skills VALUES (auth.uid(), 'c1000000-0000-4000-8000-000000000003');
 BEGIN
  INSERT INTO public.applications (user_id, opportunity_id) VALUES
  ('c1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000004');
  RAISE EXCEPTION 'Cross-user insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE public.users SET is_active = false;
  RAISE EXCEPTION 'Client identity update allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO public.skills (name) VALUES ('Forbidden catalog write');
  RAISE EXCEPTION 'Catalog write allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000002', true);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.users) <> 1 OR (SELECT count(*) FROM public.profiles) <> 1
 OR (SELECT count(*) FROM public.applications) <> 0 OR (SELECT count(*) FROM public.user_skills) <> 0
 THEN RAISE EXCEPTION 'User B isolation failed'; END IF;
 UPDATE public.profiles SET headline = 'Stolen', study_year = 'first', interests = '[]', remote_preferred = false, phone = '+1 555 0100', github_url = 'https://github.com/thief' WHERE user_id = 'c1000000-0000-4000-8000-000000000001';
 IF FOUND THEN RAISE EXCEPTION 'Cross-user profile update allowed'; END IF;
 DELETE FROM public.applications;
 IF FOUND THEN RAISE EXCEPTION 'Cross-user delete allowed'; END IF;
 INSERT INTO public.applications (user_id, opportunity_id) VALUES
 (auth.uid(), 'c1000000-0000-4000-8000-000000000004');
 UPDATE public.applications SET status = 'applied' WHERE user_id = auth.uid();
 DELETE FROM public.applications WHERE user_id = auth.uid();
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
 PERFORM * FROM public.skills;
 PERFORM * FROM public.opportunities;
 IF EXISTS (SELECT 1 FROM public.opportunities WHERE NOT is_active) THEN
  RAISE EXCEPTION 'Anonymous read of hidden opportunities allowed';
 END IF;
 PERFORM * FROM public.opportunity_skills;
 BEGIN
  PERFORM * FROM public.profiles;
  RAISE EXCEPTION 'Anonymous private access allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE auth.users SET email = 'c1-updated@example.invalid'
WHERE id = 'c1000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 IF (SELECT email FROM public.users WHERE id = 'c1000000-0000-4000-8000-000000000001') <> 'c1-updated@example.invalid'
 THEN RAISE EXCEPTION 'Auth email synchronization failed'; END IF;
END $$;
DELETE FROM auth.users WHERE id = 'c1000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.profiles WHERE user_id = 'c1000000-0000-4000-8000-000000000001')
 OR EXISTS (SELECT 1 FROM public.applications WHERE user_id = 'c1000000-0000-4000-8000-000000000001')
 OR EXISTS (SELECT 1 FROM public.user_skills WHERE user_id = 'c1000000-0000-4000-8000-000000000001')
 THEN RAISE EXCEPTION 'Auth deletion cascade failed'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS: Auth synchronization, two-user isolation, anonymous/catalog permissions and deletion cascades' AS result;

-- Source-health state is server-only; no browser role can read or forge baselines.
BEGIN;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN
  PERFORM * FROM public.ingestion_source_state;
  RAISE EXCEPTION 'Client source-state read allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN
  PERFORM * FROM public.ingestion_source_state;
  RAISE EXCEPTION 'Anonymous source-state read allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;

-- Account deletion: only the API's role may run delete_own_account; it removes one account and
-- everything below it, refuses while private files remain, and leaves other students untouched.
BEGIN;
INSERT INTO auth.users (id, email) VALUES
 ('c5000000-0000-4000-8000-000000000001', 'delete-owner@example.invalid'),
 ('c5000000-0000-4000-8000-000000000002', 'delete-other@example.invalid');
INSERT INTO public.opportunities (id, title, opportunity_type, url, source, source_id) VALUES
 ('c5000000-0000-4000-8000-000000000003', 'C5 fixture', 'internship', 'https://example.invalid/c5-rls', 'c5-test', 'rls');
INSERT INTO public.applications (user_id, opportunity_id) VALUES
 ('c5000000-0000-4000-8000-000000000001', 'c5000000-0000-4000-8000-000000000003'),
 ('c5000000-0000-4000-8000-000000000002', 'c5000000-0000-4000-8000-000000000003');
INSERT INTO public.cv_documents (id, user_id, storage_path, media_type, size_bytes, sha256) VALUES
 ('c5000000-0000-4000-8000-000000000004', 'c5000000-0000-4000-8000-000000000001',
  'c5000000-0000-4000-8000-000000000001/c5000000-0000-4000-8000-000000000004/resume.pdf', 'application/pdf', 10, repeat('a', 64));
INSERT INTO public.saved_searches (user_id, name, search) VALUES
 ('c5000000-0000-4000-8000-000000000001', 'C5 search', 'python');
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'delete_own_account' AND p.prosecdef
   AND p.proconfig @> ARRAY['search_path=""'])
 THEN RAISE EXCEPTION 'delete_own_account must be SECURITY DEFINER with a fixed search_path'; END IF;
 IF has_function_privilege('anon', 'public.delete_own_account(uuid)', 'EXECUTE')
 OR has_function_privilege('authenticated', 'public.delete_own_account(uuid)', 'EXECUTE')
 OR has_function_privilege('service_role', 'public.delete_own_account(uuid)', 'EXECUTE')
 THEN RAISE EXCEPTION 'delete_own_account is executable by a client role'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c5000000-0000-4000-8000-000000000001', true);
DO $$ BEGIN
 BEGIN
  PERFORM public.delete_own_account(auth.uid());
  RAISE EXCEPTION 'Authenticated user can execute delete_own_account';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.delete_own_account('c5000000-0000-4000-8000-000000000002');
  RAISE EXCEPTION 'Authenticated user can delete another account';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- The owner's own file: the function must refuse while it exists.
 INSERT INTO storage.objects (bucket_id, name) VALUES ('private-cvs',
  'c5000000-0000-4000-8000-000000000001/c5000000-0000-4000-8000-000000000004/resume.pdf');
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN
  PERFORM public.delete_own_account('c5000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'Anonymous user can execute delete_own_account';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 BEGIN
  PERFORM public.delete_own_account('c5000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'Account deleted while private files remain';
 EXCEPTION WHEN object_not_in_prerequisite_state THEN NULL; END;
 IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = 'c5000000-0000-4000-8000-000000000001')
 THEN RAISE EXCEPTION 'A refused deletion removed the account'; END IF;
END $$;
SET LOCAL storage.allow_delete_query = 'true';
DELETE FROM storage.objects WHERE bucket_id = 'private-cvs'
 AND name LIKE 'c5000000-0000-4000-8000-000000000001/%';
DO $$ BEGIN
 PERFORM public.delete_own_account('c5000000-0000-4000-8000-000000000001');
 IF EXISTS (SELECT 1 FROM auth.users WHERE id = 'c5000000-0000-4000-8000-000000000001')
 OR EXISTS (SELECT 1 FROM public.users WHERE id = 'c5000000-0000-4000-8000-000000000001')
 OR EXISTS (SELECT 1 FROM public.profiles WHERE user_id = 'c5000000-0000-4000-8000-000000000001')
 OR EXISTS (SELECT 1 FROM public.applications WHERE user_id = 'c5000000-0000-4000-8000-000000000001')
 OR EXISTS (SELECT 1 FROM public.cv_documents WHERE user_id = 'c5000000-0000-4000-8000-000000000001')
 OR EXISTS (SELECT 1 FROM public.saved_searches WHERE user_id = 'c5000000-0000-4000-8000-000000000001')
 THEN RAISE EXCEPTION 'delete_own_account left rows behind'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = 'c5000000-0000-4000-8000-000000000002')
 OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = 'c5000000-0000-4000-8000-000000000002')
 OR NOT EXISTS (SELECT 1 FROM public.applications WHERE user_id = 'c5000000-0000-4000-8000-000000000002')
 THEN RAISE EXCEPTION 'delete_own_account touched another account'; END IF;
 -- A second call for the same id is a harmless no-op.
 PERFORM public.delete_own_account('c5000000-0000-4000-8000-000000000001');
END $$;
ROLLBACK;
SELECT 'PASS: delete_own_account is API-only, refuses while files remain and deletes exactly one account' AS result;
