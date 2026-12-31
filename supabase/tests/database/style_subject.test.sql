-- S-PUB-02, DIG-008: a work's style and subject are ones from the lists, and lists know which works were made with AI.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(6);
INSERT INTO tenants (id, name, slug, status) VALUES ('0a270000-0000-7000-8000-0000000000a1', 'Style One', 'style-one', 'active');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, state, published_at) VALUES ('0a270000-0000-7000-8000-0000000000c1', '0a270000-0000-7000-8000-0000000000a1', 'style-one', 'Style One', 'published', now());
INSERT INTO artists (id, tenant_id, name) VALUES ('0a270000-0000-7000-8000-0000000000b1', '0a270000-0000-7000-8000-0000000000a1', 'Asha Style');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, published_at, style, subject, ai_declaration) VALUES
    ('0a270000-0000-7000-8000-0000000000d1', '0a270000-0000-7000-8000-0000000000a1', '0a270000-0000-7000-8000-0000000000b1', 'S1', 'style-test-1', 'One', 'available', now(), 'neo_tantra', 'myth_faith', 'none'),
    ('0a270000-0000-7000-8000-0000000000d2', '0a270000-0000-7000-8000-0000000000a1', '0a270000-0000-7000-8000-0000000000b1', 'S2', 'style-test-2', 'Two', 'available', now(), NULL, NULL, 'assisted'),
    ('0a270000-0000-7000-8000-0000000000d3', '0a270000-0000-7000-8000-0000000000a1', '0a270000-0000-7000-8000-0000000000b1', 'S3', 'style-test-3', 'Three', 'available', now(), NULL, NULL, 'none');
SELECT throws_ok($$UPDATE artworks SET style = 'cubist' WHERE slug = 'style-test-1'$$, '23514', NULL, 'a style from the list');
SELECT throws_ok($$UPDATE artworks SET subject = 'x' WHERE slug = 'style-test-1'$$, '23514', NULL, 'a subject from the list');
SELECT results_eq($$SELECT style, subject, ai_labelled FROM listed_works WHERE slug = 'style-test-1'$$, $$VALUES ('neo_tantra', 'myth_faith', false)$$, 'listed with both');
SELECT results_eq($$SELECT ai_labelled FROM listed_works WHERE slug LIKE 'style-test-%' ORDER BY slug$$, $$VALUES (false), (true), (false)$$, 'the gallery said that AI was used');
SET LOCAL session_replication_role = replica; -- a label without its case
INSERT INTO content_limits (case_id, target_type, target_id, title, label) VALUES (gen_random_uuid(), 'artwork', '0a270000-0000-7000-8000-0000000000d3', 'Three', 'ai');
SET LOCAL session_replication_role = origin;
SELECT is((SELECT ai_labelled FROM listed_works WHERE slug = 'style-test-3'), true, 'or a moderator did');
SELECT is(public_artwork('style-test-1')->>'style', 'neo_tantra', 'and on its page');
SELECT * FROM finish();
ROLLBACK;
