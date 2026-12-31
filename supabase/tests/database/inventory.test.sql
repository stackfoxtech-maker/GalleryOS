-- Artists, artworks and media: tenant walls, and what the public artwork page may reveal (S-PUB-03).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(15);

INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO artists (id, tenant_id, name) VALUES
    ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Asha'),
    ('00000000-0000-0000-0000-0000000006b0', '00000000-0000-0000-0000-00000000000b', 'Bala');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, retail_price_minor, cost_price_minor,
                      price_visibility, published_at) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0',
     'A-1', 'asha-shown', 'Shown', 'available', 5000000, 1234567, 'public', now()),
    ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0',
     'A-2', 'asha-hidden', 'Hidden price', 'available', 7777777, 1234567, 'on_request', now()),
    ('00000000-0000-0000-0000-0000000007a3', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0',
     'A-3', 'asha-draft', 'Unpublished', 'available', 100, NULL, 'public', NULL),
    ('00000000-0000-0000-0000-0000000007a4', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0',
     'A-4', 'asha-archived', 'Archived', 'archived', 100, NULL, 'public', NULL),
    ('00000000-0000-0000-0000-0000000007a6', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0',
     'A-6', 'asha-never', 'Archived, never shown', 'archived', 100, NULL, 'public', NULL),
    ('00000000-0000-0000-0000-0000000007a5', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0',
     'A-5', 'asha-sold', 'Sold', 'sold', 9999999, NULL, 'public', now()),
    ('00000000-0000-0000-0000-0000000007b1', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000006b0',
     'B-1', 'bala-work', 'B work', 'available', 100, NULL, 'public', now());
INSERT INTO audit_log (id, tenant_id, action, entity, entity_id) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'artwork.publish', 'artwork', '00000000-0000-0000-0000-0000000007a4');
INSERT INTO media (id, tenant_id, subject_type, subject_id, kind, storage_key, sha256, alt_text, sort_order) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'artwork', '00000000-0000-0000-0000-0000000007a1', 'image',
     'a/7a1/second', '\x00', 'second', 1),
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'artwork', '00000000-0000-0000-0000-0000000007a1', 'image',
     'a/7a1/first', '\x00', 'first', 0);

SELECT throws_ok($$INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006b0', 'A-9', 'x-y', 'x')$$,
    '23503', NULL, 'a work cannot name another gallery''s artist');
SELECT throws_ok($$INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'x-z', 'x')$$,
    '23505', NULL, 'inventory numbers are unique in a gallery');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;

-- A visitor: no gallery, no user.
SELECT is((public_artwork('asha-shown'))->'price'->>'minor', '5000000', 'a public price is shown');
SELECT is((public_artwork('asha-shown'))->'images'->0->>'key', 'a/7a1/first', 'images come in order, main image first');
SELECT ok(public_artwork('asha-hidden')->'price' = 'null'::jsonb, 'a price on request is not sent');
SELECT ok(public_artwork('asha-hidden')::text NOT LIKE '%7777777%', 'a hidden price appears nowhere in the answer');
SELECT ok(public_artwork('asha-shown')::text NOT LIKE '%1234567%', 'cost is never sent');
SELECT ok(public_artwork('asha-sold')->'price' = 'null'::jsonb, 'a sold work shows no price');
SELECT is(public_artwork('asha-draft'), NULL, 'an unpublished work is not found');
SELECT is(public_artwork('asha-archived'), '{"gone": true}'::jsonb, 'an archived work is gone');
SELECT is(public_artwork('asha-never'), NULL, 'unless visitors never saw it');
SELECT is(public_artwork(NULL, '00000000-0000-0000-0000-0000000007a1')->>'title', 'Shown', 'a short link finds a work by id');
SELECT is_empty('SELECT 1 FROM artworks', 'visitors cannot read the artworks table');

-- Inside gallery B.
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT results_eq('SELECT inventory_no FROM artworks', ARRAY['B-1'], 'gallery B sees only its own works');
SELECT is_empty($$SELECT 1 FROM media$$, 'gallery B sees none of gallery A''s images');

SELECT * FROM finish();
ROLLBACK;
