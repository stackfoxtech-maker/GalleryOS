-- Public profiles, artist identities and what the listed_* views let a visitor read (bible §11, S-PUB-05, S-PUB-07).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(26);

INSERT INTO tenants (id, name, slug, status) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'active'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'test-gallery-b', 'active'),
    ('00000000-0000-0000-0000-00000000000c', 'Gallery C', 'test-gallery-c', 'suspended');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, city, state) VALUES
    ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'test-a', 'Public A', 'Pune', 'published'),
    ('00000000-0000-0000-0000-0000000000fb', '00000000-0000-0000-0000-00000000000b', 'test-b', 'Draft B', 'Delhi', 'draft'),
    ('00000000-0000-0000-0000-0000000000fc', '00000000-0000-0000-0000-00000000000c', 'test-c', 'Closed C', 'Goa', 'published'),
    ('00000000-0000-0000-0000-0000000000fd', NULL, 'test-d', 'Unclaimed D', 'Jaipur', 'unclaimed');
INSERT INTO artists (id, tenant_id, name, birth_year) VALUES
    ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Zoë  Testwala', 1970),
    ('00000000-0000-0000-0000-0000000006b0', '00000000-0000-0000-0000-00000000000b', 'Zoe Testwala', 1970),
    ('00000000-0000-0000-0000-0000000006c0', '00000000-0000-0000-0000-00000000000c', 'अमृता', NULL);
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, retail_price_minor, cost_price_minor, price_visibility, published_at) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'test-a-1', 'Priced', 'available', 5000000, 1234567, 'public', now()),
    ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-2', 'test-a-2', 'On request', 'available', 7777777, 1234567, 'on_request', now()),
    ('00000000-0000-0000-0000-0000000007a3', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-3', 'test-a-3', 'Hidden', 'available', 8888888, 1234567, 'hidden', now()),
    ('00000000-0000-0000-0000-0000000007a4', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-4', 'test-a-4', 'Unpublished', 'available', 1, NULL, 'public', NULL),
    ('00000000-0000-0000-0000-0000000007a5', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-5', 'test-a-5', 'Sold', 'sold', 9999999, NULL, 'public', now()),
    ('00000000-0000-0000-0000-0000000007b1', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000006b0', 'B-1', 'test-b-1', 'B work', 'available', 100, NULL, 'public', now()),
    ('00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000006c0', 'C-1', 'test-c-1', 'C work', 'available', 100, NULL, 'public', now());

-- Identities
SELECT is((SELECT count(DISTINCT identity_id)::int FROM artists WHERE id IN ('00000000-0000-0000-0000-0000000006a0','00000000-0000-0000-0000-0000000006b0')), 2,
    'two galleries'' records of one name never merge by themselves');
SELECT is((SELECT i.slug FROM artists r JOIN artist_identities i ON i.id = r.identity_id WHERE r.id = '00000000-0000-0000-0000-0000000006a0'), 'zoe-testwala', 'accents and spaces become an address');
SELECT matches((SELECT i.slug FROM artists r JOIN artist_identities i ON i.id = r.identity_id WHERE r.id = '00000000-0000-0000-0000-0000000006c0'), '^artist(-[0-9a-f]{5})?$', 'a name with no Latin letters still gets an address');
SELECT throws_ok($$INSERT INTO gallery_profiles (id, slug, name, state) VALUES (gen_random_uuid(), 'test-x', 'No owner', 'published')$$, '23514', NULL, 'only an unclaimed listing has no gallery');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;

-- A visitor: no gallery, no user.
SELECT results_eq($$SELECT slug FROM listed_galleries WHERE slug LIKE 'test-%' ORDER BY slug$$, ARRAY['test-a','test-d'], 'visitors see published and unclaimed profiles, not drafts or suspended galleries');
SELECT results_eq($$SELECT slug FROM listed_works WHERE slug LIKE 'test-%' ORDER BY slug$$, ARRAY['test-a-1','test-a-2','test-a-3','test-a-5'], 'only published works of listed galleries are listed');
SELECT is((SELECT price_minor FROM listed_works WHERE slug = 'test-a-1'), 5000000::bigint, 'a public price is shown');
SELECT is((SELECT count(price_minor)::int FROM listed_works WHERE slug IN ('test-a-2','test-a-3','test-a-5')), 0, 'no price on request, hidden or sold');
SELECT ok((SELECT string_agg(w::text, ' ') FROM listed_works w) !~ '7777777|8888888|9999999|1234567', 'and those amounts appear nowhere in the row');
SELECT results_eq($$SELECT gallery_slug, works FROM listed_artists WHERE slug = 'zoe-testwala'$$, $$VALUES ('test-a'::text, 4)$$, 'an artist is listed for each gallery that shows them');
SELECT is_empty('SELECT 1 FROM gallery_profiles', 'visitors cannot read the profiles table');
SELECT is_empty('SELECT 1 FROM artist_identities', 'nor the identities');
SELECT is((public_artwork('test-a-1'))->'gallery'->>'slug', 'test-a', 'a work''s page links to its gallery''s profile');
SELECT ok((public_artwork('test-b-1'))->'gallery'->'slug' = 'null'::jsonb AND (public_artwork('test-b-1'))->'artist'->'slug' = 'null'::jsonb, 'but not to a draft one');
SELECT is((SELECT artwork_id FROM enquiry_target(NULL, 'test-a')), NULL, 'a listed gallery takes messages about no work');
SELECT is((SELECT count(*)::int FROM enquiry_target(NULL, 'test-a')), 1, 'and is found');
SELECT is_empty($$SELECT 1 FROM enquiry_target(NULL, 'test-d') UNION ALL SELECT 1 FROM enquiry_target(NULL, 'test-b')$$, 'an unclaimed or draft gallery is not');

-- Inside gallery B.
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT results_eq('SELECT slug FROM gallery_profiles', ARRAY['test-b'], 'a gallery reads only its own profile');
SELECT throws_ok($$UPDATE gallery_profiles SET state = 'published'$$, '23514', 'platform_only_state', 'and cannot publish itself');
SELECT throws_ok($$UPDATE gallery_profiles SET verification_level = 3$$, '42501', NULL, 'or verify itself');
SELECT lives_ok($$UPDATE gallery_profiles SET state = 'pending_review'$$, 'it can ask for a review');
SELECT is((SELECT slug FROM artist_matches('Zoe Testwala', 1970)), 'zoe-testwala', 'a public artist with the same name is offered as a match');
SELECT is_empty($$SELECT 1 FROM artist_matches('Zoe Testwala', 1985)$$, 'not when the birth years differ');
SELECT is((gallery_quality(app_tenant())->>'freshness')::int, 20, 'a work published today counts as fresh');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000c', true);
RESET ROLE;
UPDATE gallery_profiles SET state = 'suspended' WHERE slug = 'test-c';
SET LOCAL ROLE app;
SELECT throws_ok($$UPDATE gallery_profiles SET state = 'draft'$$, '23514', 'platform_only_state', 'a suspended profile cannot bring itself back');
SELECT is_empty($$UPDATE gallery_profiles SET name = 'Taken' WHERE slug = 'test-d' RETURNING 1$$, 'an unclaimed listing cannot be edited by a gallery');

SELECT * FROM finish();
ROLLBACK;
