-- What lists sort by, and the names search suggests (S-PUB-01, 02, 04, 13).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(9);

INSERT INTO tenants (id, name, slug, status) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'active'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'test-gallery-b', 'active');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, city, state) VALUES
    ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'test-a', 'Qwxyzal Rooms', 'Pune', 'published'),
    ('00000000-0000-0000-0000-0000000000fb', '00000000-0000-0000-0000-00000000000b', 'test-b', 'Qwxyzbo Draft', 'Delhi', 'draft');
INSERT INTO artists (id, tenant_id, name) VALUES
    ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Vexmira Testwala'),
    ('00000000-0000-0000-0000-0000000006b0', '00000000-0000-0000-0000-00000000000b', 'Vexmiro Hidden');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, published_at) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'test-a-1', 'Jqzphyr dawn', 'available', now()),
    ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-2', 'test-a-2', 'Jqzphyr dusk', 'available', NULL),
    ('00000000-0000-0000-0000-0000000007b1', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000006b0', 'B-1', 'test-b-1', 'Jqzphyr noon', 'available', now());
INSERT INTO contacts (id, tenant_id, full_name, email) VALUES ('00000000-0000-0000-0000-0000000008a0', '00000000-0000-0000-0000-00000000000a', 'Someone', 'someone@test.example');
INSERT INTO enquiries (tenant_id, id, contact_id, artwork_id, channel, message, created_at)
SELECT '00000000-0000-0000-0000-00000000000a', gen_random_uuid(), '00000000-0000-0000-0000-0000000008a0', '00000000-0000-0000-0000-0000000007a1', 'web', 'Hello', now() - age
  FROM unnest(ARRAY['1 day','13 days','15 days']::interval[]) age;

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;

SELECT is((SELECT heat FROM listed_works WHERE slug = 'test-a-1'), 6, 'heat counts each enquiry of the last two weeks as three');
SELECT is((SELECT quality_score FROM listed_galleries WHERE slug = 'test-a'), 0, 'a score is stored, not worked out while listing');
SELECT lives_ok('SELECT refresh_quality()', 'the hourly job runs without a gallery');
SELECT cmp_ok((SELECT quality_score FROM listed_galleries WHERE slug = 'test-a'), '>=', 20, 'and stores the score of a published gallery');
SELECT is((SELECT quality_score FROM listed_works WHERE slug = 'test-a-1'), (SELECT quality_score FROM listed_galleries WHERE slug = 'test-a'), 'its works carry the same score');

SELECT results_eq($$SELECT kind, slug FROM public_suggest('vexmra')$$, $$VALUES ('artist'::text, 'vexmira-testwala'::text)$$, 'a misspelt name finds the public artist, not one of a draft gallery');
SELECT results_eq($$SELECT slug FROM public_suggest('jqzphyr')$$, ARRAY['test-a-1'], 'only published works are suggested');
SELECT results_eq($$SELECT slug FROM public_suggest('qwxyz')$$, ARRAY['test-a'], 'and only listed galleries');
SELECT is_empty($$SELECT 1 FROM public_suggest('someone@test.example')$$, 'nothing private is');

SELECT * FROM finish();
ROLLBACK;
