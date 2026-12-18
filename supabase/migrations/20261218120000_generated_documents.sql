-- Tailored CVs and cover letters a student generated for a job, listed in Resumes -> Tailored for jobs.
-- The PDF lives in the existing private bucket at {user_id}/generated/{document_id}.pdf; the bucket's
-- owner-folder policies (cv_objects_select/insert/delete) already cover that path.
CREATE TABLE public.generated_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    opportunity_id uuid REFERENCES public.opportunities(id) ON DELETE SET NULL,
    kind text NOT NULL CHECK (kind IN ('resume', 'cover-letter')),
    title text NOT NULL,
    organization text NOT NULL DEFAULT '',
    filename text NOT NULL,
    storage_path text NOT NULL UNIQUE,
    size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
    written_by text CHECK (written_by IN ('model', 'profile')),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT generated_documents_owner_path CHECK (
      storage_path = user_id::text || '/generated/' || id::text || '.pdf')
);
CREATE INDEX ix_generated_documents_user_created ON public.generated_documents(user_id, created_at DESC);
ALTER TABLE public.generated_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.generated_documents FROM anon, authenticated;
-- Owner-only: a student reads, records and deletes only their own documents. No UPDATE: a document
-- is immutable; generating again makes a new one.
GRANT SELECT, INSERT, DELETE ON public.generated_documents TO authenticated;
CREATE POLICY generated_documents_owner_select ON public.generated_documents FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));
CREATE POLICY generated_documents_owner_insert ON public.generated_documents FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY generated_documents_owner_delete ON public.generated_documents FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));
GRANT ALL ON public.generated_documents TO service_role;
