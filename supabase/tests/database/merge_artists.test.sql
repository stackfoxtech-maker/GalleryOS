-- S-ART-01: one artist entered twice becomes one, and nothing of either is lost.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(21);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test'), ('00000000-0000-0000-0000-0000000000a2', 'fan@a.test');
INSERT INTO tenants (id, name, slug) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO locations (id, tenant_id, name, kind) VALUES ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000000a', 'Main', 'gallery');
INSERT INTO artists (id, tenant_id, name, birth_year, death_year, city, notes, also_known) VALUES
    ('00000000-0000-0000-0000-0000000002a1', '00000000-0000-0000-0000-00000000000a', 'Asha Rao', NULL, NULL, 'Pune', 'one', NULL),
    ('00000000-0000-0000-0000-0000000002a2', '00000000-0000-0000-0000-00000000000a', 'Asha  Raao', 1950, 2001, 'Delhi', 'two', 'A. Rao'),
    ('00000000-0000-0000-0000-0000000002a3', '00000000-0000-0000-0000-00000000000a', 'Meera Sen', 1960, NULL, NULL, NULL, NULL),
    ('00000000-0000-0000-0000-0000000002a4', '00000000-0000-0000-0000-00000000000a', 'Meera Sen', 1990, NULL, NULL, NULL, NULL),
    ('00000000-0000-0000-0000-0000000002b1', '00000000-0000-0000-0000-00000000000b', 'Asha Rao', NULL, NULL, NULL, NULL, NULL);
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, title, status, slug) VALUES ('00000000-0000-0000-0000-0000000003a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000002a2', 'A-1', 'Dawn', 'available', 'dawn-a1');
INSERT INTO artist_entries (id, tenant_id, artist_id, kind, title) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000002a2', 'award', 'Akademi Award');
INSERT INTO follows (follower_id, target_type, target_id) SELECT '00000000-0000-0000-0000-0000000000a2', 'artist', identity_id FROM artists WHERE id = '00000000-0000-0000-0000-0000000002a2';
INSERT INTO short_links (code, tenant_id, target_type, target_id, channel, created_by) VALUES
    ('AAAAAAA1', '00000000-0000-0000-0000-00000000000a', 'artist', '00000000-0000-0000-0000-0000000002a1', 'label', '00000000-0000-0000-0000-0000000000a1'),
    ('AAAAAAA2', '00000000-0000-0000-0000-00000000000a', 'artist', '00000000-0000-0000-0000-0000000002a2', 'label', '00000000-0000-0000-0000-0000000000a1');
SET LOCAL session_replication_role = replica;
INSERT INTO media (id, tenant_id, subject_type, subject_id, storage_key, sha256, kind, sort_order) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'artist', '00000000-0000-0000-0000-0000000002a1', 'k1', 'x', 'image', 0), (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'artist', '00000000-0000-0000-0000-0000000002a2', 'k2', 'x', 'image', 0);
SET LOCAL session_replication_role = DEFAULT;
CREATE TEMP TABLE old AS SELECT identity_id FROM artists WHERE id = '00000000-0000-0000-0000-0000000002a2';

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
SET LOCAL ROLE app;
SELECT results_eq('SELECT name, other_name FROM alike_artists()', $$VALUES ('Asha Rao', 'Asha  Raao')$$, 'two spellings are suggested; another gallery and other birth years are not');
SELECT throws_ok($$DELETE FROM artists WHERE id = '00000000-0000-0000-0000-0000000002a3'$$, NULL, NULL, 'the API cannot delete an artist by itself');
SELECT is(merge_artists('00000000-0000-0000-0000-0000000002a1', '00000000-0000-0000-0000-0000000002b1'), 'not_found', 'not with another gallery''s artist');
SELECT is(merge_artists('00000000-0000-0000-0000-0000000002b1', '00000000-0000-0000-0000-0000000002a1'), 'not_found', 'nor into one');
SELECT is(merge_artists('00000000-0000-0000-0000-0000000002a1', '00000000-0000-0000-0000-0000000002a1'), 'not_found', 'nor with itself');
SELECT is(merge_artists('00000000-0000-0000-0000-0000000002a1', '00000000-0000-0000-0000-0000000002a2'), 'merged', 'two entries become one');
SELECT is((SELECT count(*)::int FROM artists), 3, 'one is gone');
SELECT results_eq($$SELECT birth_year, death_year, city, notes, also_known FROM artists WHERE id = '00000000-0000-0000-0000-0000000002a1'$$, $$VALUES (1950, 2001, 'Pune', E'one\ntwo', 'Asha  Raao, A. Rao')$$, 'empty facts are filled in, the others stay');
SELECT is((SELECT artist_id::text FROM artworks), '00000000-0000-0000-0000-0000000002a1', 'the work moved');
SELECT is((SELECT artist_id::text FROM artist_entries), '00000000-0000-0000-0000-0000000002a1', 'the CV moved');
SELECT is((SELECT string_agg(storage_key, ',' ORDER BY sort_order) FROM media WHERE subject_id = '00000000-0000-0000-0000-0000000002a1'), 'k1,k2', 'pictures come after its own');
SELECT is((SELECT count(*)::int FROM short_links WHERE target_id = '00000000-0000-0000-0000-0000000002a1'), 2, 'both printed codes lead to it');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM follows WHERE target_id = (SELECT identity_id FROM artists WHERE id = '00000000-0000-0000-0000-0000000002a1')), 1, 'the follower follows the one that is left');
SELECT is((SELECT count(*)::int FROM follows WHERE target_id = (SELECT identity_id FROM old)), 0, 'and not a page of nobody');

-- What names a person stays with that person.
SET LOCAL session_replication_role = replica;
INSERT INTO payout_accounts (id, tenant_id, artist_id, holder_name, number_enc, number_last4, ifsc, created_by) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000002a3', 'Meera Sen', '\x00', '1234', 'HDFC0000001', '00000000-0000-0000-0000-0000000000a1');
SET LOCAL session_replication_role = DEFAULT;
SET LOCAL ROLE app;
SELECT is(merge_artists('00000000-0000-0000-0000-0000000002a1', '00000000-0000-0000-0000-0000000002a3'), 'has_papers', 'an artist with a bank account does not go into another');
SELECT is((SELECT count(*)::int FROM artists), 3, 'and nothing changed');
SELECT is(merge_artists('00000000-0000-0000-0000-0000000002a3', '00000000-0000-0000-0000-0000000002a4'), 'merged', 'but another can go into it');
SELECT is((SELECT birth_year FROM artists WHERE id = '00000000-0000-0000-0000-0000000002a3'), 1960, 'its own year stays');
SELECT is((SELECT also_known FROM artists WHERE id = '00000000-0000-0000-0000-0000000002a3'), NULL, 'the same name is not repeated');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM artists WHERE tenant_id = '00000000-0000-0000-0000-00000000000b'), 1, 'the other gallery is untouched');
SELECT ok(NOT has_function_privilege('anon', 'merge_artists(uuid, uuid)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'merge_artists(uuid, uuid)', 'EXECUTE'), 'nobody calls it from outside');
SELECT * FROM finish();
ROLLBACK;
