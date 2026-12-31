-- S-PUB-07, S-PUB-09: links about artists and shows reach visitors only when they may; undoing an import keeps an artist with links.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(8);
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
INSERT INTO auth.users (id, email) VALUES ('0a280000-0000-7000-8000-000000000001', 'plinks@x.test');
INSERT INTO tenants (id, name, slug, status) VALUES ('0a280000-0000-7000-8000-0000000000a1', 'Links One', 'plinks-one', 'active');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, state, published_at) VALUES ('0a280000-0000-7000-8000-0000000000c1', '0a280000-0000-7000-8000-0000000000a1', 'plinks-one', 'Links One', 'published', now());
INSERT INTO artists (id, tenant_id, name) VALUES ('0a280000-0000-7000-8000-0000000000b1', '0a280000-0000-7000-8000-0000000000a1', 'Plinks Artist');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, published_at) VALUES
    ('0a280000-0000-7000-8000-0000000000d1', '0a280000-0000-7000-8000-0000000000a1', '0a280000-0000-7000-8000-0000000000b1', 'L1', 'plinks-1', 'One', 'available', now());
INSERT INTO media_links (id, tenant_id, subject_type, subject_id, provider, url, role, title, visibility, rights_basis, consent_withdrawn_at, health)
SELECT gen_random_uuid(), '0a280000-0000-7000-8000-0000000000a1', 'artist', '0a280000-0000-7000-8000-0000000000b1', 'web', 'https://x.test/' || n, 'talk', n, v, 'own', w, h
  FROM (VALUES ('open', 'public', NULL::timestamptz, 'ok'), ('private', 'private', NULL, 'ok'), ('story', 'story', NULL, 'ok'), ('taken back', 'public', now(), 'ok'), ('dead', 'public', NULL, 'broken')) x (n, v, w, h);
SELECT set_config('app.tenant_id', '', true), set_config('app.user_id', '', true);
SET LOCAL ROLE app;
SELECT results_eq($$SELECT title, gallery FROM public_profile_links('artist', (SELECT slug FROM listed_artists WHERE artist_id = '0a280000-0000-7000-8000-0000000000b1'))$$, $$VALUES ('open', 'Links One')$$, 'only the public one that works');
SELECT is_empty($$SELECT 1 FROM public_profile_links('show', (SELECT slug FROM listed_artists WHERE artist_id = '0a280000-0000-7000-8000-0000000000b1'))$$, 'an artist is no show');
SELECT is_empty($$SELECT 1 FROM public_links('plinks-1', NULL, true)$$, 'and none are on the work');
RESET ROLE;
UPDATE gallery_profiles SET state = 'draft' WHERE id = '0a280000-0000-7000-8000-0000000000c1';
SET LOCAL ROLE app;
SELECT is_empty($$SELECT 1 FROM media_links$$, 'visitors cannot read the table');
RESET ROLE;
SELECT is_empty($$SELECT 1 FROM artist_identities i, public_profile_links('artist', i.slug) l JOIN artists r ON r.id = '0a280000-0000-7000-8000-0000000000b1' WHERE i.id = r.identity_id$$, 'nothing once the gallery is not public');

INSERT INTO imports (id, tenant_id, kind, status, file_name, columns, rows, mapping, created_by) VALUES ('0a280000-0000-7000-8000-0000000000e1', '0a280000-0000-7000-8000-0000000000a1', 'works', 'done', 'x.csv', '[]', '[]', '{}', '0a280000-0000-7000-8000-000000000001');
INSERT INTO artists (id, tenant_id, name, import_id) VALUES
    ('0a280000-0000-7000-8000-0000000000b2', '0a280000-0000-7000-8000-0000000000a1', 'With a link', '0a280000-0000-7000-8000-0000000000e1'),
    ('0a280000-0000-7000-8000-0000000000b3', '0a280000-0000-7000-8000-0000000000a1', 'Without', '0a280000-0000-7000-8000-0000000000e1');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, import_id) VALUES
    ('0a280000-0000-7000-8000-0000000000d2', '0a280000-0000-7000-8000-0000000000a1', '0a280000-0000-7000-8000-0000000000b1', 'L2', 'plinks-2', 'Two', 'available', '0a280000-0000-7000-8000-0000000000e1');
INSERT INTO media_links (id, tenant_id, subject_type, subject_id, provider, url, role, title, visibility, rights_basis) VALUES
    (gen_random_uuid(), '0a280000-0000-7000-8000-0000000000a1', 'artist', '0a280000-0000-7000-8000-0000000000b2', 'web', 'https://x.test/a', 'talk', 'a', 'public', 'own'),
    (gen_random_uuid(), '0a280000-0000-7000-8000-0000000000a1', 'artwork', '0a280000-0000-7000-8000-0000000000d2', 'web', 'https://x.test/b', 'talk', 'b', 'public', 'own');
SELECT set_config('app.tenant_id', '0a280000-0000-7000-8000-0000000000a1', true), set_config('app.user_id', '0a280000-0000-7000-8000-000000000001', true);
SET LOCAL ROLE app;
SELECT is(undo_import('0a280000-0000-7000-8000-0000000000e1'), 1, 'a work with a link stays when its import is undone');
SELECT results_eq($$SELECT name FROM artists WHERE import_id IS NOT NULL$$, $$VALUES ('With a link'::text)$$, 'so does an artist with one, and the other goes');
SELECT is((SELECT count(*)::int FROM media_links WHERE title IN ('a', 'b')), 2, 'with their links');
SELECT * FROM finish();
ROLLBACK;
