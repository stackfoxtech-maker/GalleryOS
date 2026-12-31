-- Shows: what the public sees and when (S-EXH-02, S-PUB-08, S-PUB-09).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(20);

INSERT INTO tenants (id, name, slug, status) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'active'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'test-gallery-b', 'active');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, city, state, places) VALUES
    ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'test-a', 'Test A', 'Pune', 'published',
     '[{"id":"p1","name":"Fort","address":"1 Lane","city":"Mumbai","timezone":"Asia/Kolkata","hours":{},"closed":[],"access":[]}]'),
    ('00000000-0000-0000-0000-0000000000fb', '00000000-0000-0000-0000-00000000000b', 'test-b', 'Test B', 'Delhi', 'draft', '[]');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Artist A');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, edition_size, published_at) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'test-a-1', 'One', 'available', 5, now()),
    ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-2', 'test-a-2', 'Private', 'available', 1, NULL);
INSERT INTO editions (id, tenant_id, artwork_id, kind, copy_no) VALUES
    ('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000007a1', 'numbered', 1),
    ('00000000-0000-0000-0000-0000000009a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000007a1', 'numbered', 2),
    ('00000000-0000-0000-0000-0000000009a3', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000007a2', 'numbered', 1);
INSERT INTO exhibitions (id, tenant_id, slug, title, starts_on, ends_on, preview_on, place_id, venue_name, venue_address, venue_city, venue_timezone, published_at, cancelled_at)
SELECT ('00000000-0000-0000-0000-0000000005' || k)::uuid, t::uuid, 'test-show-' || k, 'Show ' || k, d + s, d + e, d + p, place, 'Hall', '9 Road', 'Goa', z, pub, can
  FROM (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d) x, (VALUES
    ('a1', '00000000-0000-0000-0000-00000000000a', -1, 1, NULL::int, 'p1', 'Asia/Kolkata', now(), NULL::timestamptz),
    ('a2', '00000000-0000-0000-0000-00000000000a', 5, 9, NULL, NULL, 'Asia/Kolkata', now(), NULL),
    ('a3', '00000000-0000-0000-0000-00000000000a', 5, 9, 0, 'gone', 'Asia/Kolkata', now(), NULL),
    ('a4', '00000000-0000-0000-0000-00000000000a', -9, -3, NULL, NULL, 'Not/AZone', now(), NULL),
    ('a5', '00000000-0000-0000-0000-00000000000a', -1, 1, NULL, NULL, 'Asia/Kolkata', NULL, NULL),
    ('a6', '00000000-0000-0000-0000-00000000000a', -1, 1, NULL, NULL, 'Asia/Kolkata', NULL, now()),
    ('b1', '00000000-0000-0000-0000-00000000000b', -1, 1, NULL, NULL, 'Asia/Kolkata', now(), NULL)) v(k, t, s, e, p, place, z, pub, can);
INSERT INTO exhibition_works (tenant_id, exhibition_id, edition_id, position)
SELECT s.tenant_id, s.id, e.id, 1 FROM exhibitions s JOIN editions e ON e.tenant_id = s.tenant_id WHERE s.slug LIKE 'test-show-a%';

SELECT throws_ok($$UPDATE exhibitions SET ends_on = starts_on - 1 WHERE slug = 'test-show-a1'$$, '23514', NULL, 'a show cannot end before it starts');
SELECT throws_ok($$UPDATE exhibitions SET preview_on = starts_on + 1 WHERE slug = 'test-show-a1'$$, '23514', NULL, 'nor be previewed after its first day');
SELECT throws_ok($$INSERT INTO exhibition_works VALUES ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000005b1', '00000000-0000-0000-0000-0000000009a1', 1)$$, '23503', NULL, 'a show holds only its own gallery''s works');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;

SELECT is_empty('SELECT 1 FROM exhibitions', 'a visitor reads no show from the table');
SELECT results_eq($$SELECT slug, state FROM listed_shows WHERE slug LIKE 'test-show-%' ORDER BY 1$$,
    $$VALUES ('test-show-a1', 'open'), ('test-show-a2', 'upcoming'), ('test-show-a3', 'upcoming'), ('test-show-a4', 'past')$$, 'only published shows of a listed gallery, an unknown time zone included');
SELECT is((SELECT city FROM listed_shows WHERE slug = 'test-show-a1'), 'Mumbai', 'the place comes from the public profile');
SELECT is((SELECT city FROM listed_shows WHERE slug = 'test-show-a3'), 'Goa', 'or from the show when that place is gone');
SELECT ok(NOT (SELECT place ? 'id' FROM listed_shows WHERE slug = 'test-show-a1'), 'its id stays inside');
SELECT results_eq($$SELECT DISTINCT l.slug FROM listed_show_works w JOIN listed_shows l ON l.id = w.show_id WHERE l.slug LIKE 'test-show-%' ORDER BY 1$$,
    ARRAY['test-show-a1', 'test-show-a3', 'test-show-a4'], 'the works of a coming show are hidden until its preview day');
SELECT is((SELECT count(*)::int FROM listed_show_works WHERE show_id = '00000000-0000-0000-0000-0000000005a1'), 1, 'two copies are one work, and an unpublished work is left out');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is((SELECT count(*)::int FROM exhibitions), 1, 'a gallery sees its own shows');
UPDATE exhibitions SET title = 'Taken' WHERE slug = 'test-show-a1';
SELECT is((SELECT title FROM listed_shows WHERE slug = 'test-show-a1'), 'Show a1', 'and cannot change another''s');
SELECT is_empty('SELECT 1 FROM exhibition_works', 'nor read its checklist');
SELECT throws_ok($$DELETE FROM exhibitions$$, '42501', NULL, 'a show is cancelled, never deleted');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
UPDATE exhibitions SET cancelled_at = now(), published_at = NULL WHERE slug = 'test-show-a1';
SELECT is_empty($$SELECT 1 FROM listed_shows WHERE slug = 'test-show-a1'$$, 'a cancelled show leaves the public lists');
SELECT is_empty($$SELECT 1 FROM listed_show_works WHERE show_id = '00000000-0000-0000-0000-0000000005a1'$$, 'with its works');
SELECT throws_ok($$UPDATE exhibitions SET published_at = now() WHERE slug = 'test-show-a1'$$, '23514', NULL, 'and cannot be published again');
SELECT is(today_in('Pacific/Kiritimati') - today_in('Pacific/Pago_Pago') IN (1, 2), true, 'today depends on where the show is');
SELECT is(today_in('Not/AZone'), today_in('Asia/Kolkata'), 'an unknown zone reads as India');

RESET ROLE;
UPDATE tenants SET status = 'suspended' WHERE id = '00000000-0000-0000-0000-00000000000a';
SELECT is_empty($$SELECT 1 FROM listed_shows WHERE slug LIKE 'test-show-a%'$$, 'a suspended gallery''s shows leave too');

SELECT * FROM finish();
ROLLBACK;
