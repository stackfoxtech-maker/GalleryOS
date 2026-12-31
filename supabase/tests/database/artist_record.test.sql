-- S-ART-02, CON-011: the artist record: what the public page says, what stays inside, and the export block on every work.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(19);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, state, published_at) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'gallery-a', 'Gallery A', 'published', now()),
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000b', 'gallery-b', 'Gallery B', 'published', now());
INSERT INTO locations (id, tenant_id, name, kind) VALUES ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000000a', 'Main', 'gallery');
INSERT INTO contacts (id, tenant_id, full_name) VALUES
    ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera'), ('00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-00000000000b', 'Dev');
INSERT INTO artists (id, tenant_id, name) VALUES
    ('00000000-0000-0000-0000-0000000002a1', '00000000-0000-0000-0000-00000000000a', 'Asha Rao Test'), ('00000000-0000-0000-0000-0000000002b1', '00000000-0000-0000-0000-00000000000b', 'Asha Rao Test');
-- Both galleries list the same person.
UPDATE artists SET identity_id = (SELECT identity_id FROM artists WHERE id = '00000000-0000-0000-0000-0000000002a1') WHERE id = '00000000-0000-0000-0000-0000000002b1';
CREATE TEMP TABLE page AS SELECT slug FROM artist_identities WHERE id = (SELECT identity_id FROM artists WHERE id = '00000000-0000-0000-0000-0000000002a1');
GRANT SELECT ON page TO app;
INSERT INTO artist_entries (id, tenant_id, artist_id, kind, title, place, year) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000002a1', 'award', 'Akademi Award', 'Delhi', 2019),
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000002b1', 'award', 'akademi award', NULL, 2019),
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000002b1', 'press', 'A review', 'The Hindu', 2020);

SELECT is((SELECT count(*)::int FROM listed_artist_entries WHERE slug = (SELECT slug FROM page)), 0, 'no CV in public before a work is');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, title, status, published_at, slug) VALUES
    ('00000000-0000-0000-0000-0000000003a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000002a1', 'A-1', 'Dawn', 'available', now(), 'dawn-a1'),
    ('00000000-0000-0000-0000-0000000003b1', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000002b1', 'B-1', 'Dusk', 'available', now(), 'dusk-b1');
SELECT is((SELECT string_agg(kind || ' ' || year, ', ' ORDER BY kind) FROM listed_artist_entries WHERE slug = (SELECT slug FROM page)), 'award 2019, press 2020', 'what two galleries both wrote is said once');
UPDATE artworks SET status = 'archived', published_at = NULL WHERE id = '00000000-0000-0000-0000-0000000003b1';
SELECT is((SELECT string_agg(kind, ', ') FROM listed_artist_entries WHERE slug = (SELECT slug FROM page)), 'award', 'a gallery without public works adds nothing');
SELECT is((SELECT represented FROM listed_artists WHERE artist_id = '00000000-0000-0000-0000-0000000002a1'), false, 'shown, unless the gallery says represented');
UPDATE artists SET representation = 'represented' WHERE id = '00000000-0000-0000-0000-0000000002a1';
SELECT is((SELECT represented FROM listed_artists WHERE artist_id = '00000000-0000-0000-0000-0000000002a1'), true, 'represented');
SELECT is((SELECT count(*)::int FROM information_schema.columns WHERE table_name IN ('listed_artists','listed_artist_entries') AND column_name IN ('notes','artist_share_bps','contact_id','estate','art_treasure')), 0,
          'notes, share, contact and flag are not in the public views');

SELECT throws_ok($$UPDATE artists SET birth_year = 1950, death_year = 1940 WHERE id = '00000000-0000-0000-0000-0000000002a1'$$, '23514', NULL, 'nobody dies before their birth');
SELECT throws_ok($$UPDATE artists SET website = 'javascript:alert(1)' WHERE id = '00000000-0000-0000-0000-0000000002a1'$$, '23514', NULL, 'only web addresses');
SELECT throws_ok($$UPDATE artists SET instagram = 'a/../b' WHERE id = '00000000-0000-0000-0000-0000000002a1'$$, '23514', NULL, 'only an Instagram name');
SELECT throws_ok($$UPDATE artists SET contact_id = '00000000-0000-0000-0000-0000000008b1' WHERE id = '00000000-0000-0000-0000-0000000002a1'$$, '23503', NULL, 'the contact is one of the same gallery');

-- An export sale, tried again after each change.
INSERT INTO tax_settings (tenant_id) VALUES ('00000000-0000-0000-0000-00000000000a');
INSERT INTO invoices (id, tenant_id, contact_id, kind, location_id, fy, buyer_name, taxable_minor, supply_type, created_by)
VALUES ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a1', 'tax_invoice', '00000000-0000-0000-0000-0000000001a1', '2026-27', 'Meera', 100000, 'export', '00000000-0000-0000-0000-0000000000a1');
INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, description, unit_minor, artwork_id)
VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000f001', 1, 'Dawn', 100000, '00000000-0000-0000-0000-0000000003a1');
CREATE FUNCTION pg_temp.issue() RETURNS text LANGUAGE plpgsql AS $$
BEGIN
    UPDATE invoices SET status = 'issued', number = 'T/1', issued_at = now(), supplier_name = 'A' WHERE id = '00000000-0000-0000-0000-00000000f001';
    RAISE EXCEPTION 'went through';
EXCEPTION WHEN OTHERS THEN RETURN SQLERRM;
END $$;
SELECT is(pg_temp.issue(), 'went through', 'an ordinary artist: the sale abroad is issued');
UPDATE artists SET art_treasure = true WHERE id = '00000000-0000-0000-0000-0000000002a1';
SELECT is(pg_temp.issue(), 'export_blocked', 'marked an art treasure: it is not, though the work has no mark of its own');
UPDATE invoices SET supply_type = 'domestic' WHERE id = '00000000-0000-0000-0000-00000000f001';
SELECT is(pg_temp.issue(), 'went through', 'a sale in India is');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
SET LOCAL ROLE app;
SELECT is((SELECT count(*)::int FROM artist_entries), 1, 'a gallery reads its own CV entries only');
SELECT throws_ok($$INSERT INTO artist_entries (id, tenant_id, artist_id, kind, title) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000002b1', 'award', 'x')$$, '42501', NULL, 'and writes only its own');
SELECT throws_ok($$INSERT INTO artist_entries (id, tenant_id, artist_id, kind, title) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000002b1', 'award', 'x')$$, '23503', NULL, 'for its own artists');
SELECT throws_ok($$UPDATE artist_entries SET title = 'y'$$, '42501', NULL, 'an entry is removed and added, not changed');
SELECT lives_ok($$DELETE FROM artist_entries$$, 'removing');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM artist_entries WHERE tenant_id = '00000000-0000-0000-0000-00000000000b'), 2, 'leaves the entries of others');

SELECT * FROM finish();
ROLLBACK;
