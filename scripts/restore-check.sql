-- What a Gallery OS database holds and how it is protected, one line each, to compare a restored copy with its source.
-- Reads only. Use: psql "<connection string>" -At -v ON_ERROR_STOP=1 -f scripts/restore-check.sql > copy.txt
-- See docs/runbooks/backup-and-restore.md.
SET default_transaction_read_only = on;
\echo # rows
SELECT format('rows %s.%s %s', n.nspname, c.relname, (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', n.nspname, c.relname), false, true, '')))[1])
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition AND (n.nspname = 'public' OR (n.nspname, c.relname) IN (('auth', 'users'), ('auth', 'identities'), ('auth', 'mfa_factors')))
 ORDER BY n.nspname, c.relname;
\echo # structure
SELECT 'migration ' || max(version) FROM supabase_migrations.schema_migrations;
SELECT format('columns %s %s', count(*), md5(string_agg(format('%s.%s %s %s %s', table_name, column_name, data_type, is_nullable, column_default), ',' ORDER BY table_name, column_name))) FROM information_schema.columns WHERE table_schema = 'public';
SELECT format('constraints %s %s', count(*), md5(string_agg(conrelid::regclass || conname || pg_get_constraintdef(oid), ',' ORDER BY conrelid::regclass::text, conname))) FROM pg_constraint WHERE connamespace = 'public'::regnamespace;
SELECT format('indexes %s %s', count(*), md5(string_agg(indexdef, ',' ORDER BY indexname))) FROM pg_indexes WHERE schemaname = 'public';
SELECT format('functions %s %s', count(*), md5(string_agg(p.oid::regprocedure || replace(p.prosrc, E'\r', '') || p.prosecdef, ',' ORDER BY p.oid::regprocedure::text)))
  FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e');
-- Ours on the sign-in tables too: `supabase db dump` leaves those out, and without them new people get no account here.
SELECT format('trigger %s %s', tgrelid::regclass, tgname) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT tgisinternal AND tgenabled = 'O' AND c.relnamespace IN ('public'::regnamespace, 'auth'::regnamespace) ORDER BY 1;
\echo # protection
SELECT format('rls %s of %s tables', count(*) FILTER (WHERE relrowsecurity AND relforcerowsecurity), count(*)) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p');
SELECT format('policies %s %s', count(*), md5(string_agg(tablename || policyname || cmd || roles::text || coalesce(qual, '') || coalesce(with_check, ''), ',' ORDER BY tablename, policyname))) FROM pg_policies WHERE schemaname = 'public';
SELECT format('grants %s %s', grantee, md5(string_agg(what, ',' ORDER BY what))) FROM (
  SELECT grantee, table_name || '.' || column_name || privilege_type AS what FROM information_schema.column_privileges WHERE table_schema = 'public'
  UNION ALL SELECT grantee, specific_name::text FROM (SELECT grantee, regexp_replace(specific_name, '_\d+$', '') AS specific_name FROM information_schema.routine_privileges WHERE routine_schema = 'public') r
) g WHERE grantee IN ('PUBLIC', 'anon', 'authenticated', 'app', 'app_worker', 'app_platform', 'app_hr') GROUP BY grantee ORDER BY grantee;
SELECT format('login %s bypasses rls: %s, member of: %s', rolname, rolbypassrls, (SELECT string_agg(m.roleid::regrole::text, ' ' ORDER BY m.roleid::regrole::text) FROM pg_auth_members m WHERE m.member = r.oid)) FROM pg_roles r WHERE rolname LIKE 'gallery\_%' ORDER BY rolname;
\echo # newest
SELECT format('newest audit %s', max(at)) FROM audit_log;
SELECT format('newest event %s, waiting %s', max(occurred_at), count(*) FILTER (WHERE published_at IS NULL)) FROM outbox;
