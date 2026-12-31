-- S-INV-04: a picture kept private, or whose licence has ended, never gets out.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(14);
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
INSERT INTO auth.users (id, email) VALUES ('0a250000-0000-7000-8000-000000000001', 'media-one@x.test');
INSERT INTO tenants (id, name, slug, status) VALUES ('0a250000-0000-7000-8000-0000000000a1', 'Media One', 'media-one', 'active');
INSERT INTO gallery_profiles (id, tenant_id, name, slug, state, published_at) VALUES (gen_random_uuid(), '0a250000-0000-7000-8000-0000000000a1', 'Media One', 'media-one-test', 'published', now())
    ON CONFLICT (tenant_id) DO UPDATE SET state = 'published', published_at = now();
INSERT INTO artists (id, tenant_id, name) VALUES ('0a250000-0000-7000-8000-0000000000b1', '0a250000-0000-7000-8000-0000000000a1', 'Asha');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, category, status, published_at) VALUES
    ('0a250000-0000-7000-8000-0000000000d1', '0a250000-0000-7000-8000-0000000000a1', '0a250000-0000-7000-8000-0000000000b1', 'M1', 'media-test-one', 'One', 'painting', 'available', now());
INSERT INTO media (id, tenant_id, subject_type, subject_id, kind, storage_key, sha256, sort_order, role) VALUES
    ('0a250000-0000-7000-8000-0000000000e1', '0a250000-0000-7000-8000-0000000000a1', 'artwork', '0a250000-0000-7000-8000-0000000000d1', 'image', 'm/one', '\x01', 0, 'condition'),
    ('0a250000-0000-7000-8000-0000000000e2', '0a250000-0000-7000-8000-0000000000a1', 'artwork', '0a250000-0000-7000-8000-0000000000d1', 'image', 'm/two', '\x02', 1, 'back');
INSERT INTO media_links (id, tenant_id, subject_type, subject_id, provider, url, role, title, visibility, rights_basis, cover_media_id) VALUES
    ('0a250000-0000-7000-8000-0000000000c1', '0a250000-0000-7000-8000-0000000000a1', 'artwork', '0a250000-0000-7000-8000-0000000000d1', 'web', 'https://x.test/media', 'press', 'Press', 'public', 'own', '0a250000-0000-7000-8000-0000000000e1');

SELECT set_config('app.tenant_id', '0a250000-0000-7000-8000-0000000000a1', true), set_config('app.user_id', '0a250000-0000-7000-8000-000000000001', true);
SET LOCAL ROLE app;
CREATE FUNCTION pg_temp.seen() RETURNS text LANGUAGE sql AS $$ SELECT coalesce(string_agg(m->>'key', ' '), '') FROM jsonb_array_elements(public.public_artwork('media-test-one')->'images') m $$;
CREATE FUNCTION pg_temp.main() RETURNS text LANGUAGE sql AS $$ SELECT image_key FROM public.listed_works WHERE id = '0a250000-0000-7000-8000-0000000000d1' $$;
CREATE FUNCTION pg_temp.cover() RETURNS text LANGUAGE sql AS $$ SELECT cover_key FROM public.public_links('media-test-one', NULL, true) $$;
SELECT is(pg_temp.seen(), 'm/one m/two', 'both to start with');
SELECT is(public_artwork('media-test-one')->'images'->1->>'role', 'back', 'with what they show');
SELECT is(pg_temp.main(), 'm/one', 'the first is the main one');
SELECT is(pg_temp.cover(), 'm/one', 'and the chosen cover');

UPDATE media SET visibility = 'private' WHERE id = '0a250000-0000-7000-8000-0000000000e1';
SELECT is(pg_temp.seen(), 'm/two', 'a private picture is not on the page');
SELECT is(pg_temp.main(), 'm/two', 'nor on lists, where the next one takes over');
SELECT is(pg_temp.cover(), 'm/two', 'nor the cover of a link');
RESET ROLE;
SELECT is(public_content_record('artwork', 'media-test-one')->>'images', '["m/two"]', 'nor in what a report records as public');
SET LOCAL ROLE app;

UPDATE media SET rights_expires_on = (now() AT TIME ZONE 'Asia/Kolkata')::date WHERE id = '0a250000-0000-7000-8000-0000000000e2';
SELECT is(pg_temp.seen(), 'm/two', 'a licence runs to the end of its last day');
UPDATE media SET rights_expires_on = rights_expires_on - 1 WHERE id = '0a250000-0000-7000-8000-0000000000e2';
SELECT is(pg_temp.seen(), '', 'then the picture is gone');
SELECT is(pg_temp.main(), NULL, 'from lists too');
SELECT is((SELECT count(*)::int FROM media), 2, 'the gallery keeps both');

SELECT throws_ok($$UPDATE media SET role = 'selfie'$$, '23514', NULL, 'only known kinds');
SELECT throws_ok($$INSERT INTO media (id, tenant_id, subject_type, subject_id, kind, storage_key, sha256, visibility) VALUES (gen_random_uuid(), app_tenant(), 'show', gen_random_uuid(), 'image', 'm/show', '\x03', 'private')$$, '23514', NULL, 'pictures of shows are public');
SELECT * FROM finish();
ROLLBACK;
