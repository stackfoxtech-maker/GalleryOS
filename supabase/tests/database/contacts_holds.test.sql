-- Contacts and holds: tenant walls, one live hold per copy, and which holds the expiry job is given.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(14);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Asha');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, edition_size) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'a-one', 'One', 'available', 9);
INSERT INTO editions (id, tenant_id, artwork_id, copy_no)
SELECT ('00000000-0000-0000-0000-000000000e0' || n)::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000007a1', n
FROM generate_series(1, 6) n;
INSERT INTO contacts (id, tenant_id, full_name) VALUES
    ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera'),
    ('00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-00000000000b', 'Bina');
CREATE FUNCTION pg_temp.hold(n int, p tstzrange, contact text DEFAULT '8a1') RETURNS void LANGUAGE sql AS $$
    INSERT INTO holds (id, tenant_id, edition_id, contact_id, owner_id, period) VALUES
        (('00000000-0000-0000-0000-000000000d0' || n)::uuid, '00000000-0000-0000-0000-00000000000a',
         ('00000000-0000-0000-0000-000000000e0' || n)::uuid, ('00000000-0000-0000-0000-000000000' || contact)::uuid,
         '00000000-0000-0000-0000-0000000000a1', p) $$;

SELECT pg_temp.hold(1, tstzrange(now(), now() + interval '3 days'));
SELECT throws_ok($$INSERT INTO holds (id, tenant_id, edition_id, contact_id, owner_id, period) SELECT gen_random_uuid(), tenant_id, edition_id,
    contact_id, owner_id, tstzrange(now() + interval '1 day', now() + interval '9 days') FROM holds WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23P01', NULL, 'two live holds on one copy cannot overlap');
UPDATE holds SET released_at = now(), release_reason = 'released' WHERE tenant_id = '00000000-0000-0000-0000-00000000000a';
SELECT lives_ok($$INSERT INTO holds (id, tenant_id, edition_id, contact_id, owner_id, period) SELECT gen_random_uuid(), tenant_id, edition_id,
    contact_id, owner_id, period FROM holds WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, 'a released hold frees the copy');
SELECT throws_ok($$SELECT pg_temp.hold(6, tstzrange(now(), now() + interval '1 day'), '8b1')$$, '23503', NULL, 'a hold cannot name another gallery''s contact');
SELECT throws_ok($$SELECT pg_temp.hold(6, tstzrange(now(), NULL))$$, '23514', NULL, 'a hold needs an end');
SELECT throws_ok($$UPDATE holds SET released_at = now(), release_reason = NULL WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23514', NULL, 'a release says why');
SELECT throws_ok($$UPDATE contacts SET types = '{friend}' WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23514', NULL, 'contact types come from the list');
SELECT throws_ok($$UPDATE contacts SET merged_into = '00000000-0000-0000-0000-0000000008a1' WHERE id = '00000000-0000-0000-0000-0000000008b1'$$, '23503', NULL,
    'contacts cannot merge across galleries');

-- The expiry job: 2 ended, 3 ends today and was not alerted, 4 was alerted, 5 was only ever a short hold.
SELECT pg_temp.hold(2, tstzrange(now() - interval '3 days', now() - interval '1 minute'));
SELECT pg_temp.hold(3, tstzrange(now() - interval '3 days', now() + interval '5 hours'));
SELECT pg_temp.hold(4, tstzrange(now() - interval '3 days', now() + interval '5 hours'));
UPDATE holds SET expiring_notified_at = now() WHERE id = '00000000-0000-0000-0000-000000000d04';
SELECT pg_temp.hold(5, tstzrange(now(), now() + interval '5 hours'));

SELECT ok(NOT has_function_privilege('anon', 'due_holds()', 'EXECUTE'), 'browsers cannot list due holds');
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT results_eq($$SELECT hold_id FROM due_holds() WHERE hold_id::text LIKE '00000000-%'$$,
    ARRAY['00000000-0000-0000-0000-000000000d02', '00000000-0000-0000-0000-000000000d03']::uuid[], 'due: ended holds and those ending within a day, once');
SELECT is_empty('SELECT 1 FROM holds', 'holds are invisible outside a gallery');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is_empty('SELECT 1 FROM holds UNION ALL SELECT 1 FROM editions', 'gallery B sees none of gallery A''s holds or copies');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT is((SELECT count(*)::int FROM holds), 6, 'gallery A sees its own');
INSERT INTO activities (id, tenant_id, contact_id, kind, body, created_by) VALUES
    (gen_random_uuid(), app_tenant(), '00000000-0000-0000-0000-0000000008a1', 'call', 'Called', '00000000-0000-0000-0000-0000000000a1');
SELECT throws_ok($$UPDATE activities SET body = 'changed'$$, '42501', NULL, 'a logged note cannot be rewritten');
SELECT throws_ok($$DELETE FROM holds$$, '42501', NULL, 'holds are never deleted');

SELECT * FROM finish();
ROLLBACK;
