-- Sign-ins reach the log of every gallery the person works in, sessions stay inside the gallery, exports expire.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(13);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test'), ('00000000-0000-0000-0000-0000000000a2', 'staff@a.test'), ('00000000-0000-0000-0000-0000000000b1', 'owner@b.test');
INSERT INTO tenants (id, name, slug) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO memberships (id, tenant_id, user_id, status) VALUES
    ('00000000-0000-0000-0000-000000000da1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', 'active'),
    ('00000000-0000-0000-0000-000000000da2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a2', 'active'),
    ('00000000-0000-0000-0000-000000000db1', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1', 'active');
SELECT is(device_name('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'), 'Chrome on Windows', 'names a browser');
SELECT is(device_name('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605 Version/19.0 Mobile Safari/604.1'), 'Safari on iPhone', 'and a phone');
SELECT is(device_name('node'), 'Unknown device', 'and says when it cannot');

INSERT INTO auth.sessions (id, user_id, created_at, user_agent) VALUES
    ('00000000-0000-0000-0000-00000000c0a1', '00000000-0000-0000-0000-0000000000a1', now(), 'Mozilla Windows Chrome'),
    ('00000000-0000-0000-0000-00000000c0a2', '00000000-0000-0000-0000-0000000000a2', now(), 'Mozilla Windows Chrome'),
    ('00000000-0000-0000-0000-00000000c0b1', '00000000-0000-0000-0000-0000000000b1', now(), 'Mozilla Windows Chrome');
SELECT is((SELECT diff FROM audit_log WHERE entity_id = '00000000-0000-0000-0000-00000000c0a2'), '{"device": "Chrome on Windows", "new_device": false}', 'a first sign-in is logged, and is not an alert');
INSERT INTO auth.sessions (id, user_id, created_at, user_agent) VALUES
    ('00000000-0000-0000-0000-00000000c0a3', '00000000-0000-0000-0000-0000000000a2', now(), 'Mozilla Windows Chrome'),
    ('00000000-0000-0000-0000-00000000c0a4', '00000000-0000-0000-0000-0000000000a2', now(), 'Mozilla iPhone Safari');
SELECT results_eq($$SELECT aggregate_id FROM outbox WHERE type = 'session.new_device' AND tenant_id = '00000000-0000-0000-0000-00000000000a'$$,
    ARRAY['00000000-0000-0000-0000-00000000c0a4'::uuid], 'only the new device alerts');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
SELECT is((SELECT count(*)::int FROM visible_sessions()), 4, 'the gallery''s sessions, not another''s');
SELECT ok(NOT end_session('00000000-0000-0000-0000-00000000c0b1'), 'another gallery''s session cannot be ended');
SELECT ok(end_session('00000000-0000-0000-0000-00000000c0a4'), 'one of ours can');
SELECT is(session_live('00000000-0000-0000-0000-00000000c0a4')::text || session_live('00000000-0000-0000-0000-00000000c0b1')::text, 'falsetrue', 'and it is over at once');
SELECT throws_ok('SELECT * FROM auth.sessions', '42501', NULL, 'the app cannot read sessions itself');
INSERT INTO exports (id, tenant_id, kind, requested_by) VALUES ('00000000-0000-0000-0000-000000000ea1', app_tenant(), 'full', app_user());
SELECT throws_ok($$UPDATE exports SET expires_at = now() + interval '5 days'$$, '42501', NULL, 'an export''s end cannot be moved');
SELECT throws_ok($$INSERT INTO exports (id, tenant_id, kind, requested_by, expires_at) VALUES (gen_random_uuid(), app_tenant(), 'full', app_user(), now() + interval '30 days')$$, '23514', NULL, 'nor start late');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is((SELECT count(*)::int FROM exports), 0, 'another gallery sees no export');
SELECT * FROM finish();
ROLLBACK;
