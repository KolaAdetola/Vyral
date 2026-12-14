-- Supabase exposes every table in the `public` schema through its Data API (PostgREST) to anyone
-- holding the project's publishable (anon) key, which is public by design. Vywal never uses that
-- API: the web app and worker connect through Prisma as the tables' owner, and RLS does not apply
-- to the owner. Enabling RLS with NO policies therefore hides these tables (users, encrypted
-- tokens, OAuth states...) from the Data API without changing anything for the app.
--
-- Every later migration that creates a table in `public` must enable RLS on it too.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
