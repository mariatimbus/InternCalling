-- Account deletion (DELETE /api/v1/me). The API calls this function after it has deleted the
-- student's private Storage folder with their own token; the student id always comes from the
-- API's verified token, never from a request body.
--
-- Foreign keys checked before writing this migration: every table that belongs to a student
-- cascades, so deleting the Auth user removes everything and nothing blocks or is left behind:
--   public.users            -> auth.users(id)    ON DELETE CASCADE
--   public.profiles, public.applications, public.user_skills, public.cv_documents,
--   public.profile_entries, public.profile_resumes, public.profile_workflows,
--   public.saved_searches   -> public.users(id)  ON DELETE CASCADE
--   public.profile_resumes(document_id, user_id) -> public.cv_documents ON DELETE CASCADE
-- No other table references public.users or auth.users, so no table needed a fix.
CREATE FUNCTION public.delete_own_account(uid uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'delete_own_account: uid is required' USING ERRCODE = '22004';
  END IF;
  -- Files must already be gone: the API deletes them first, through Storage, so no private
  -- object is left without an owner.
  IF EXISTS (SELECT 1 FROM storage.objects
             WHERE bucket_id = 'private-cvs' AND (storage.foldername(name))[1] = uid::text) THEN
    RAISE EXCEPTION 'delete_own_account: private files remain' USING ERRCODE = '55000';
  END IF;
  DELETE FROM auth.users WHERE id = uid;
  -- Normally already removed by the cascade; also covers a mirror row without an Auth user.
  DELETE FROM public.users WHERE id = uid;
END;
$$;

ALTER FUNCTION public.delete_own_account(uuid) OWNER TO postgres;
-- Supabase grants EXECUTE on new public functions to anon, authenticated and service_role by
-- default; only the API's database role (postgres, through the pooler) may run this one.
REVOKE ALL ON FUNCTION public.delete_own_account(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_own_account(uuid) TO postgres;
