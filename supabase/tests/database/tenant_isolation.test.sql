-- Tenant isolation and database guards for the R0 tables (bible §25.4, §26.2).
-- Runs with `supabase test db`; everything is rolled back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(21);

-- Structure ----------------------------------------------------------------------------------
SELECT is((SELECT count(*)::int FROM pg_roles
           WHERE rolname IN ('app','app_worker','app_platform','app_hr') AND NOT rolbypassrls AND NOT rolcanlogin),
          4, 'application roles cannot log in or bypass RLS');

SELECT is((SELECT array_agg(c.relname::text ORDER BY c.relname)
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind = 'r'
             AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id')
             AND NOT (c.relrowsecurity AND c.relforcerowsecurity)),
          NULL, 'every table with tenant_id has RLS enabled and forced');

SELECT is((SELECT count(*)::int FROM information_schema.role_table_grants
           WHERE grantee IN ('anon','authenticated') AND table_schema = 'public'),
          0, 'Data API roles have no access to public tables');

SELECT is((SELECT count(*)::int FROM permissions), 59, '56 permission keys are seeded, 2 for challans and 1 for bank details');
SELECT is((SELECT count(*)::int FROM roles WHERE tenant_id IS NULL), 14, '14 built-in gallery roles are seeded');

-- Fixtures (as the migration owner) ----------------------------------------------------------
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
    ('00000000-0000-0000-0000-0000000000a1', 'asha@a.test', '{"display_name":"Asha"}'),
    ('00000000-0000-0000-0000-0000000000b1', 'bala@b.test', '{}');

SELECT is((SELECT display_name FROM users WHERE id = '00000000-0000-0000-0000-0000000000a1'),
          'Asha', 'sign-up creates the users row with the given display name');
SELECT is((SELECT display_name FROM users WHERE id = '00000000-0000-0000-0000-0000000000b1'),
          'bala', 'display name falls back to the email name');

INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO locations (id, tenant_id, name, kind) VALUES
    ('00000000-0000-0000-0000-0000000001a0', '00000000-0000-0000-0000-00000000000a', 'A main', 'gallery'),
    ('00000000-0000-0000-0000-0000000001b0', '00000000-0000-0000-0000-00000000000b', 'B main', 'gallery');
INSERT INTO memberships (id, tenant_id, user_id, status) VALUES
    ('00000000-0000-0000-0000-0000000002a0', '00000000-0000-0000-0000-00000000000a',
     '00000000-0000-0000-0000-0000000000a1', 'active'),
    ('00000000-0000-0000-0000-0000000002b0', '00000000-0000-0000-0000-00000000000b',
     '00000000-0000-0000-0000-0000000000b1', 'active');
INSERT INTO roles (id, tenant_id, code, name, default_scope) VALUES
    ('00000000-0000-0000-0000-0000000003b0', '00000000-0000-0000-0000-00000000000b', 'B_CUSTOM', 'B only', 'all');
INSERT INTO approvals (id, tenant_id, action, entity, entity_id, requested_by, summary) VALUES
    ('00000000-0000-0000-0000-0000000004a0', '00000000-0000-0000-0000-00000000000a', 'refund', 'invoice',
     gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1', 'x');

-- Act as the API inside tenant A --------------------------------------------------------------
-- Both grants roll back with the test: pgTAP lives in extensions, and PostgreSQL 16+ needs an explicit
-- membership before the migration owner may switch to a role it created.
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);

SELECT results_eq('SELECT name FROM locations', ARRAY['A main'], 'tenant A sees only its own locations');
SELECT results_eq('SELECT slug FROM tenants', ARRAY['gallery-a'], 'tenant A sees only its own tenant');
SELECT results_eq('SELECT tenant_id FROM memberships',
                  ARRAY['00000000-0000-0000-0000-00000000000a'::uuid], 'tenant A sees only its own memberships');
SELECT results_eq('SELECT code FROM roles WHERE tenant_id IS NOT NULL', ARRAY[]::text[],
                  'tenant A cannot see tenant B custom roles');

SELECT throws_ok($$INSERT INTO locations (id, tenant_id, name, kind) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000b', 'sneaky', 'storage')$$,
    '42501', NULL, 'tenant A cannot write rows into tenant B');

SELECT is_empty($$UPDATE locations SET name = 'taken' WHERE id = '00000000-0000-0000-0000-0000000001b0' RETURNING id$$,
                'tenant A cannot update tenant B rows');

SELECT throws_ok($$INSERT INTO member_roles (tenant_id, membership_id, role_id) VALUES
    ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000002a0',
     '00000000-0000-0000-0000-0000000003b0')$$,
    '23514', 'foreign_role', 'a membership cannot take another tenant''s role');

SELECT lives_ok($$INSERT INTO member_roles (tenant_id, membership_id, role_id)
    SELECT '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000002a0', id
    FROM roles WHERE tenant_id IS NULL AND code = 'OWN'$$,
    'a membership can take a built-in role');

SELECT throws_ok($$UPDATE approvals SET status = 'approved', decided_by = requested_by, decided_at = now()$$,
    '23514', NULL, 'nobody approves their own request without the single-approver flag');

SELECT throws_ok($$INSERT INTO permissions VALUES ('x.y.z', 'made up')$$,
    '42501', NULL, 'the application cannot add permission keys');

SELECT throws_ok($$DELETE FROM audit_log$$, '42501', NULL, 'the application cannot delete audit rows');

SELECT lives_ok($$INSERT INTO outbox (event_id, tenant_id, type, aggregate_id, data) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'test.created', gen_random_uuid(), '{}')$$,
    'the application writes outbox events for its own tenant');

SELECT throws_ok($$INSERT INTO outbox (event_id, tenant_id, type, aggregate_id, data) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000b', 'test.created', gen_random_uuid(), '{}')$$,
    '42501', NULL, 'the application cannot write outbox events for another tenant');

-- Without a tenant set, nothing is visible (fail closed).
SELECT set_config('app.tenant_id', '', true);
SELECT set_config('app.user_id', '', true);
SELECT is_empty('SELECT 1 FROM locations', 'no tenant set means no rows');

SELECT * FROM finish();
ROLLBACK;
