-- C6 provenance: source aliases are server-only, unique per identity, and cannot
-- dangle or delete an opportunity. official_closed is the only new inactive reason.
BEGIN;
INSERT INTO public.opportunities (id, title, opportunity_type, url, source, source_id, is_active)
VALUES ('a6000000-0000-4000-8000-000000000001', 'Alias Fixture Intern', 'internship',
        'https://careers.example/acme/jobs/alias-fixture', 'careers.acme', 'alias-fixture', true);
INSERT INTO public.opportunity_source_aliases (source, source_id, opportunity_id, source_url)
VALUES ('careers.acme', 'alias-fixture', 'a6000000-0000-4000-8000-000000000001',
        'https://careers.example/acme/jobs/alias-fixture'),
       ('arbeitnow.arbeitnow', 'aggregated-fixture', 'a6000000-0000-4000-8000-000000000001', NULL);

DO $$ BEGIN
 BEGIN
  INSERT INTO public.opportunity_source_aliases (source, source_id, opportunity_id)
  VALUES ('arbeitnow.arbeitnow', 'aggregated-fixture', 'a6000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'One source identity was stored twice';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  INSERT INTO public.opportunity_source_aliases (source, source_id, opportunity_id)
  VALUES ('lever.fixture', 'orphan', 'a6000000-0000-4000-8000-0000000000ff');
  RAISE EXCEPTION 'Alias for a missing opportunity was stored';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
  DELETE FROM public.opportunities WHERE id = 'a6000000-0000-4000-8000-000000000001';
  RAISE EXCEPTION 'An opportunity with source aliases was deleted';
 EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN NULL; END;
END $$;

UPDATE public.opportunities SET is_active = false, inactive_reason = 'official_closed'
WHERE id = 'a6000000-0000-4000-8000-000000000001';
DO $$ BEGIN
 BEGIN
  UPDATE public.opportunities SET inactive_reason = 'closed_somewhere'
  WHERE id = 'a6000000-0000-4000-8000-000000000001';
  RAISE EXCEPTION 'An unknown inactive reason was accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;

SET LOCAL ROLE authenticated;
DO $$ BEGIN
 BEGIN
  PERFORM * FROM public.opportunity_source_aliases;
  RAISE EXCEPTION 'Client alias read allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO public.opportunity_source_aliases (source, source_id, opportunity_id)
  VALUES ('client.forged', 'x', 'a6000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'Client alias write allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN
  PERFORM * FROM public.opportunity_source_aliases;
  RAISE EXCEPTION 'Anonymous alias read allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.opportunity_source_aliases
     WHERE opportunity_id = 'a6000000-0000-4000-8000-000000000001') <> 2
 THEN RAISE EXCEPTION 'Server role cannot read source aliases'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'PASS: source aliases are unique, server-only and never dangle; official_closed accepted' AS result;
