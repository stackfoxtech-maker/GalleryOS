-- S-ADM-08, §6.9: an agent sees a gallery only while its owner (or, in an emergency, a colleague) lets them, and only what was agreed.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(37);
GRANT USAGE ON SCHEMA extensions TO app, app_platform;
GRANT app, app_platform TO current_user WITH INHERIT FALSE, SET TRUE;

INSERT INTO auth.users (id, email) VALUES ('0a220000-0000-7000-8000-000000000001', 'sup-owner@x.test'), ('0a220000-0000-7000-8000-000000000002', 'sup-staff@x.test'),
    ('0a220000-0000-7000-8000-000000000003', 'sup-agent@x.test'), ('0a220000-0000-7000-8000-000000000004', 'sup-second@x.test');
INSERT INTO auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
    VALUES (gen_random_uuid(), '0a220000-0000-7000-8000-000000000003', 'Phone', 'totp', 'verified', now(), now(), 'X'); -- staff do nothing without one
INSERT INTO platform_staff (user_id, role) VALUES ('0a220000-0000-7000-8000-000000000003', 'SUP'), ('0a220000-0000-7000-8000-000000000004', 'SUP');
INSERT INTO tenants (id, name, slug, status) VALUES ('0a220000-0000-7000-8000-0000000000a1', 'Sup One', 'sup-one', 'active'), ('0a220000-0000-7000-8000-0000000000a2', 'Sup Two', 'sup-two', 'active');
INSERT INTO memberships (id, tenant_id, user_id, status) VALUES ('0a220000-0000-7000-8000-0000000000e1', '0a220000-0000-7000-8000-0000000000a1', '0a220000-0000-7000-8000-000000000001', 'active'),
    ('0a220000-0000-7000-8000-0000000000e2', '0a220000-0000-7000-8000-0000000000a1', '0a220000-0000-7000-8000-000000000002', 'active');
INSERT INTO member_roles (tenant_id, membership_id, role_id) SELECT '0a220000-0000-7000-8000-0000000000a1', m.id::uuid, r.id
  FROM (VALUES ('0a220000-0000-7000-8000-0000000000e1', 'OWN'), ('0a220000-0000-7000-8000-0000000000e2', 'MGR')) m (id, code) JOIN roles r ON r.code = m.code AND r.tenant_id IS NULL;

CREATE FUNCTION pg_temp.act(n int, tenant text) RETURNS void LANGUAGE sql AS $$
    SELECT set_config('app.user_id', '0a220000-0000-7000-8000-00000000000' || n, true), set_config('app.tenant_id', CASE WHEN tenant = '' THEN '' ELSE '0a220000-0000-7000-8000-0000000000' || tenant END, true)
$$;
GRANT EXECUTE ON FUNCTION pg_temp.act(int, text) TO app, app_platform;
PREPARE ask(uuid, text[], boolean) AS INSERT INTO support_grants (id, tenant_id, agent_user_id, scopes, minutes, ticket, reason, emergency)
    VALUES ($1, '0a220000-0000-7000-8000-0000000000a1', app_user(), $2, 60, 'T-1', 'Help', $3);
PREPARE allow(uuid) AS UPDATE support_grants SET approved_by = app_user(), starts_at = now(), ends_at = now() + make_interval(mins => minutes) WHERE id = $1;
PREPARE confirm(uuid) AS UPDATE support_grants SET confirmed_by = app_user(), starts_at = now(), ends_at = now() + make_interval(mins => minutes) WHERE id = $1;

-- Asking
SET LOCAL ROLE app_platform;
SELECT pg_temp.act(3, '');
SELECT throws_ok($$EXECUTE ask('0a220000-0000-7000-8000-0000000000b1', '{everything}', false)$$, '23514', 'support_request', 'only for a known scope');
SELECT throws_ok($$EXECUTE ask('0a220000-0000-7000-8000-0000000000b1', '{}', false)$$, '23514', NULL, 'and for at least one');
SELECT lives_ok($$EXECUTE ask('0a220000-0000-7000-8000-0000000000b1', '{inventory}', false)$$, 'an agent asks');
SELECT throws_ok($$EXECUTE ask('0a220000-0000-7000-8000-0000000000b2', '{people}', false)$$, '23505', NULL, 'one request at a time');
SELECT throws_ok($$EXECUTE confirm('0a220000-0000-7000-8000-0000000000b1')$$, '23514', NULL, 'staff cannot confirm what is not an emergency');
SELECT throws_ok($$UPDATE support_grants SET approved_by = app_user()$$, '42501', NULL, 'nor write that the gallery approved');
SELECT throws_ok($$UPDATE support_grants SET scopes = '{people}'$$, '42501', NULL, 'nor change what they asked for');
SELECT is((SELECT count(*)::int FROM artworks), 0, 'and they see no business records');
RESET ROLE;

-- Allowing
SET LOCAL ROLE app;
SELECT pg_temp.act(3, 'a1');
SELECT is((SELECT count(*)::int FROM acting_grants), 0, 'a request alone shows nothing');
SELECT throws_ok($$EXECUTE allow('0a220000-0000-7000-8000-0000000000b1')$$, NULL, NULL, 'an agent cannot allow their own request');
SELECT pg_temp.act(2, 'a1');
SELECT throws_ok($$EXECUTE allow('0a220000-0000-7000-8000-0000000000b1')$$, '42501', 'support_approver', 'nor can someone who does not manage access');
SELECT pg_temp.act(1, 'a1');
SELECT throws_ok($$UPDATE support_grants SET approved_by = '0a220000-0000-7000-8000-000000000002', starts_at = now(), ends_at = now() + interval '1 hour'$$, '23514', 'support_approval', 'nobody approves in another''s name');
SELECT throws_ok($$UPDATE support_grants SET approved_by = app_user(), starts_at = now(), ends_at = now() + interval '9 hours'$$, '23514', NULL, 'nor for longer than was asked');
SELECT lives_ok($$EXECUTE allow('0a220000-0000-7000-8000-0000000000b1')$$, 'the owner allows it');
SELECT throws_ok($$UPDATE support_grants SET starts_at = now() + interval '1 day', ends_at = now() + interval '25 hours'$$, '23514', 'support_grant_fixed', 'and its time is fixed then');
SELECT pg_temp.act(3, 'a1');
SELECT is((SELECT count(*)::int FROM acting_grants), 0, 'nothing shows before the agent opens it');
RESET ROLE;

-- In the gallery
SET LOCAL ROLE app_platform;
SELECT pg_temp.act(3, '');
UPDATE support_grants SET opened_at = now() WHERE id = '0a220000-0000-7000-8000-0000000000b1';
RESET ROLE;
SET LOCAL ROLE app;
SELECT pg_temp.act(3, 'a1');
SELECT results_eq('SELECT permission_key FROM acting_grants ORDER BY 1', ARRAY['inventory.import.run', 'inventory.price.read', 'inventory.work.read'], 'the agent has the keys of the scope');
SELECT is((SELECT authorised_by FROM support_session(app_user(), app_tenant())), '0a220000-0000-7000-8000-000000000001'::uuid, 'on the word of the owner');
SELECT pg_temp.act(3, 'a2');
SELECT is((SELECT count(*)::int FROM acting_grants), 0, 'and nothing in another gallery');
SELECT pg_temp.act(4, 'a1');
SELECT is((SELECT count(*)::int FROM acting_grants), 0, 'nor does a colleague have it');
SELECT pg_temp.act(3, 'a1');
SELECT throws_ok($$UPDATE support_grants SET revoked_at = now(), ended_by = app_user()$$, '42501', 'support_approver', 'inside the gallery an agent cannot touch grants');
SELECT lives_ok($$INSERT INTO support_requests (tenant_id, grant_id, agent_user_id, authorised_by, method, path) SELECT app_tenant(), id, app_user(), authorised_by, 'GET', '/v1/artworks' FROM support_session(app_user(), app_tenant())$$, 'a request goes on record');
SELECT throws_ok($$UPDATE support_requests SET path = '/'$$, '42501', NULL, 'which cannot be changed');
SELECT throws_ok($$DELETE FROM support_requests$$, '42501', NULL, 'or removed');
SELECT pg_temp.act(1, 'a2');
SELECT is((SELECT count(*)::int FROM support_requests) + (SELECT count(*)::int FROM support_grants), 0, 'other galleries see neither');
SELECT pg_temp.act(2, 'a1');
SELECT is((SELECT count(*)::int FROM acting_grants WHERE permission_key = 'inventory.work.write'), 1, 'members keep their own permissions');

-- Ending
RESET ROLE;
UPDATE platform_staff SET revoked_at = now() WHERE user_id = '0a220000-0000-7000-8000-000000000003';
SET LOCAL ROLE app;
SELECT pg_temp.act(3, 'a1');
SELECT is((SELECT count(*)::int FROM acting_grants), 0, 'someone who left the staff has nothing');
RESET ROLE;
UPDATE platform_staff SET revoked_at = NULL WHERE user_id = '0a220000-0000-7000-8000-000000000003';
SET LOCAL ROLE app;
SELECT pg_temp.act(3, 'a1');
SELECT is((SELECT count(*)::int FROM acting_grants), 3, '(back on the staff)');
SELECT pg_temp.act(1, 'a1');
SELECT lives_ok($$UPDATE support_grants SET revoked_at = now(), ended_by = app_user()$$, 'the owner ends it');
SELECT throws_ok($$UPDATE support_grants SET revoked_at = NULL, ended_by = NULL$$, '23514', 'support_grant_fixed', 'for good');
SELECT pg_temp.act(3, 'a1');
SELECT is((SELECT count(*)::int FROM acting_grants), 0, 'and the agent has nothing at once');
RESET ROLE;

-- An emergency
SET LOCAL ROLE app_platform;
SELECT pg_temp.act(3, '');
EXECUTE ask('0a220000-0000-7000-8000-0000000000b3', '{inventory}', true);
SELECT throws_ok($$EXECUTE confirm('0a220000-0000-7000-8000-0000000000b3')$$, '23514', NULL, 'an emergency needs a second person');
RESET ROLE;
SET LOCAL ROLE app;
SELECT pg_temp.act(1, 'a1');
SELECT throws_ok($$EXECUTE allow('0a220000-0000-7000-8000-0000000000b3')$$, '23514', 'support_approval', 'the gallery is not asked');
RESET ROLE;
SET LOCAL ROLE app_platform;
SELECT pg_temp.act(4, '');
SELECT lives_ok($$EXECUTE confirm('0a220000-0000-7000-8000-0000000000b3')$$, 'another member of staff confirms');
RESET ROLE;

-- By itself
INSERT INTO support_grants (id, tenant_id, agent_user_id, scopes, minutes, ticket, reason, requested_at) VALUES ('0a220000-0000-7000-8000-0000000000b4', '0a220000-0000-7000-8000-0000000000a1', '0a220000-0000-7000-8000-000000000003', '{people}', 60, 'T-2', 'Old', now() - interval '8 days');
SET LOCAL ROLE app;
SELECT pg_temp.act(1, 'a1');
SELECT throws_ok($$EXECUTE allow('0a220000-0000-7000-8000-0000000000b4')$$, '23514', 'support_approval', 'a request is open for seven days');
RESET ROLE;
SET LOCAL session_replication_role = replica;
UPDATE support_grants SET opened_at = now() - interval '2 hours', starts_at = now() - interval '61 minutes', ends_at = now() - interval '1 minute' WHERE id = '0a220000-0000-7000-8000-0000000000b3';
SET LOCAL session_replication_role = origin;
SELECT is((SELECT count(*)::int FROM support_session('0a220000-0000-7000-8000-000000000003', '0a220000-0000-7000-8000-0000000000a1')), 0, 'when its time is over there is no session');
SELECT ok(NOT has_function_privilege('authenticated', 'support_session(uuid, uuid)', 'EXECUTE') AND NOT has_table_privilege('anon', 'acting_grants', 'SELECT'), 'none of it is open to the hosted API''s roles');
SELECT * FROM finish();
ROLLBACK;
