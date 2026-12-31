-- Imports: undo removes only untouched imported records, nothing else can be deleted, one gallery never sees another's.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(9);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO imports (id, tenant_id, kind, file_name, columns, rows, mapping, status, created_by) VALUES
    ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000000a', 'works', 'w.csv', '[]', '[]', '{}', 'done', '00000000-0000-0000-0000-0000000000a1'),
    ('00000000-0000-0000-0000-0000000001a2', '00000000-0000-0000-0000-00000000000a', 'contacts', 'c.csv', '[]', '[]', '{}', 'done', '00000000-0000-0000-0000-0000000000a1');
INSERT INTO artists (id, tenant_id, name, import_id) VALUES
    ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'By hand', NULL),
    ('00000000-0000-0000-0000-0000000006a1', '00000000-0000-0000-0000-00000000000a', 'Goes', '00000000-0000-0000-0000-0000000001a1'),
    ('00000000-0000-0000-0000-0000000006a2', '00000000-0000-0000-0000-00000000000a', 'Stays', '00000000-0000-0000-0000-0000000001a1');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, version, import_id) VALUES
    ('00000000-0000-0000-0000-0000000007a0', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-0', 'a-i0', 'By hand', 'available', 1, NULL),
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a1', 'A-1', 'a-i1', 'Untouched', 'available', 1, '00000000-0000-0000-0000-0000000001a1'),
    ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a2', 'A-2', 'a-i2', 'Edited', 'available', 2, '00000000-0000-0000-0000-0000000001a1'),
    ('00000000-0000-0000-0000-0000000007a3', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a2', 'A-3', 'a-i3', 'Has a copy', 'available', 1, '00000000-0000-0000-0000-0000000001a1');
INSERT INTO editions (id, tenant_id, artwork_id, kind, copy_no) VALUES ('00000000-0000-0000-0000-000000000e01', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000007a3', 'numbered', 1);
INSERT INTO contacts (id, tenant_id, full_name, import_id) VALUES
    ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Goes', '00000000-0000-0000-0000-0000000001a2'),
    ('00000000-0000-0000-0000-0000000008a2', '00000000-0000-0000-0000-00000000000a', 'Edited', '00000000-0000-0000-0000-0000000001a2');
UPDATE contacts SET phone = '1' WHERE id = '00000000-0000-0000-0000-0000000008a2';

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is((SELECT count(*)::int FROM imports), 0, 'another gallery sees no import');
SELECT is(undo_import('00000000-0000-0000-0000-0000000001a1'), 0, 'and undoes nothing');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT throws_ok($$DELETE FROM artworks WHERE id = '00000000-0000-0000-0000-0000000007a0'$$, '23514', 'only_imports_are_undone', 'a work added by hand is not deleted');
SELECT throws_ok($$DELETE FROM artists WHERE id = '00000000-0000-0000-0000-0000000006a0'$$, '23514', 'only_imports_are_undone', 'nor an artist');
SELECT is(undo_import('00000000-0000-0000-0000-0000000001a1'), 2, 'undo keeps the edited work and the one with a copy');
SELECT results_eq($$SELECT title FROM artworks ORDER BY title$$, ARRAY['By hand', 'Edited', 'Has a copy'], 'the untouched one is gone');
SELECT results_eq($$SELECT name FROM artists ORDER BY name$$, ARRAY['By hand', 'Stays'], 'and so is the artist nobody needs');
SELECT is(undo_import('00000000-0000-0000-0000-0000000001a2'), 1, 'an edited contact stays');
SELECT results_eq($$SELECT full_name FROM contacts$$, ARRAY['Edited'], 'the other is gone');
SELECT * FROM finish();
ROLLBACK;
