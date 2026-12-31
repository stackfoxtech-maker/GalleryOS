-- Editions: labels, proofs numbered on their own, a retired copy stays out of sales.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(6);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Asha');
INSERT INTO contacts (id, tenant_id, full_name) VALUES ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, edition_size) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'a-ed', 'One', 'available', 5);
INSERT INTO editions (id, tenant_id, artwork_id, kind, copy_no) VALUES
    ('00000000-0000-0000-0000-000000000e01', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000007a1', 'numbered', 1),
    ('00000000-0000-0000-0000-000000000e02', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000007a1', 'ap', 1);
SELECT is(edition_label('numbered', 3, 25) || ', ' || edition_label('ap', 1, 25), '3/25, AP 1', 'copies are named as on the print');
SELECT throws_ok($$INSERT INTO editions (id, tenant_id, artwork_id, kind, copy_no) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000007a1', 'ap', 1)$$, '23505', NULL, 'one AP 1 per work');
SELECT throws_ok($$UPDATE editions SET retired_at = now() WHERE id = '00000000-0000-0000-0000-000000000e02'$$, '23514', NULL, 'retiring takes a reason');
UPDATE editions SET retired_at = now(), retired_reason = 'torn' WHERE id = '00000000-0000-0000-0000-000000000e02';
SELECT throws_ok($$INSERT INTO holds (id, tenant_id, edition_id, contact_id, owner_id, period) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a',
    '00000000-0000-0000-0000-000000000e02', '00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000000a1', tstzrange(now(), now() + interval '1 day'))$$, '23514', 'copy_is_retired', 'a retired copy cannot be held');
SELECT lives_ok($$INSERT INTO holds (id, tenant_id, edition_id, contact_id, owner_id, period) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a',
    '00000000-0000-0000-0000-000000000e01', '00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000000a1', tstzrange(now(), now() + interval '1 day'))$$, 'another can');
SELECT ok(NOT has_column_privilege('app', 'editions', 'artwork_id', 'UPDATE'), 'a copy cannot move to another work');
SELECT * FROM finish();
ROLLBACK;
