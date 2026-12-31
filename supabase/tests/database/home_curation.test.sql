-- S-ADM-06: one draft at a time, what was published stays as it was, and visitors only ever get the live layout.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(19);
GRANT USAGE ON SCHEMA extensions TO app, app_platform;
GRANT app, app_platform TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL session_replication_role = replica;
DELETE FROM home_versions; -- a developer's own versions; the test rolls back
SET LOCAL session_replication_role = origin;
INSERT INTO auth.users (id, email) VALUES ('0a210000-0000-7000-8000-000000000001', 'home-editor@x.test');

SET LOCAL ROLE app_platform;
SELECT is(home_layout(), NULL, 'nothing is live before an editor publishes');
PREPARE add_version(uuid, text, timestamptz, timestamptz) AS
    INSERT INTO home_versions (id, layout, created_by, goes_live_at, published_at, published_by)
    VALUES ($1, jsonb_build_object('name', $2), '0a210000-0000-7000-8000-000000000001', $3, $4, CASE WHEN $3 IS NOT NULL THEN '0a210000-0000-7000-8000-000000000001'::uuid END);
SELECT lives_ok($$EXECUTE add_version('0a210000-0000-7000-8000-0000000000d1', 'draft', NULL, NULL)$$, 'a draft');
SELECT throws_ok($$EXECUTE add_version('0a210000-0000-7000-8000-0000000000d2', 'second', NULL, NULL)$$, '23505', NULL, 'only one draft');
SELECT is(home_layout(), NULL, 'a draft is not live');
SELECT lives_ok($$UPDATE home_versions SET layout = '{"name":"changed"}'$$, 'a draft can change');
SELECT throws_ok($$UPDATE home_versions SET layout = '[]'$$, '23514', NULL, 'a layout is an object');
SELECT lives_ok($$DELETE FROM home_versions$$, 'and can be discarded');

EXECUTE add_version('0a210000-0000-7000-8000-0000000000b1', 'old', now() - interval '2 days', now() - interval '2 days');
EXECUTE add_version('0a210000-0000-7000-8000-0000000000b2', 'live', now() - interval '1 hour', now() - interval '1 day');
EXECUTE add_version('0a210000-0000-7000-8000-0000000000b3', 'next', now() + interval '1 hour', now());
SELECT is(home_layout() ->> 'name', 'live', 'the newest one whose time has come is live');
SELECT throws_ok($$UPDATE home_versions SET layout = '{}' WHERE id = '0a210000-0000-7000-8000-0000000000b2'$$, '23514', 'published_home_version', 'what is live never changes');
SELECT throws_ok($$UPDATE home_versions SET layout = '{}' WHERE id = '0a210000-0000-7000-8000-0000000000b3'$$, '23514', 'published_home_version', 'nor what is scheduled');
SELECT throws_ok($$UPDATE home_versions SET cancelled_at = now() - interval '3 days' WHERE id = '0a210000-0000-7000-8000-0000000000b1'$$, '23514', 'published_home_version', 'what was live cannot be called off');
SELECT throws_ok($$DELETE FROM home_versions WHERE id = '0a210000-0000-7000-8000-0000000000b1'$$, '23514', 'published_home_version', 'nor deleted');
SELECT lives_ok($$UPDATE home_versions SET cancelled_at = now() WHERE id = '0a210000-0000-7000-8000-0000000000b3'$$, 'what is still to come can be called off');
SELECT throws_ok($$UPDATE home_versions SET cancelled_at = NULL WHERE id = '0a210000-0000-7000-8000-0000000000b3'$$, '23514', 'published_home_version', 'for good');
SELECT throws_ok($$EXECUTE add_version('0a210000-0000-7000-8000-0000000000b4', 'backdated', now() - interval '1 hour', now())$$, '23514', NULL, 'nothing goes live before it was published');
RESET ROLE;

SET LOCAL ROLE app;
SELECT is(home_layout() ->> 'name', 'live', 'visitors get the live layout');
SELECT throws_ok('SELECT * FROM home_versions', '42501', NULL, 'and nothing about the others');
RESET ROLE;
SELECT ok(NOT has_function_privilege('anon', 'home_layout()', 'EXECUTE'), 'the function is not open to the hosted API''s anonymous role');
SELECT ok(NOT has_table_privilege('authenticated', 'home_versions', 'SELECT'), 'nor the table to its signed-in role');
SELECT * FROM finish();
ROLLBACK;
