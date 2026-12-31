-- Challans and movements: nothing leaves unsold without a challan (S-CSG-03), papers and moves stay as written.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(20);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO locations (id, tenant_id, name, kind) VALUES
    ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000000a', 'Main', 'gallery'),
    ('00000000-0000-0000-0000-0000000001a2', '00000000-0000-0000-0000-00000000000a', 'Store', 'storage'),
    ('00000000-0000-0000-0000-0000000001a3', '00000000-0000-0000-0000-00000000000a', 'Meera', 'client');
INSERT INTO contacts (id, tenant_id, full_name) VALUES ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-00000000000a', 'Asha');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status)
SELECT ('00000000-0000-0000-0000-0000000005a' || n)::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000004a1', 'A-' || n, 'dc-test-' || n, 'Work ' || n, 'available' FROM generate_series(1, 3) n;
INSERT INTO editions (id, tenant_id, artwork_id, copy_no)
SELECT ('00000000-0000-0000-0000-0000000006a' || n)::uuid, '00000000-0000-0000-0000-00000000000a', ('00000000-0000-0000-0000-0000000005a' || n)::uuid, 1 FROM generate_series(1, 3) n;

CREATE FUNCTION pg_temp.move(copy int, place int, why text, at timestamptz DEFAULT now(), challan uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $$
    INSERT INTO movements (id, tenant_id, edition_id, to_location_id, reason, completed_at, challan_id)
    VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', ('00000000-0000-0000-0000-0000000006a' || copy)::uuid, ('00000000-0000-0000-0000-0000000001a' || place)::uuid, why, at, challan) $$;
INSERT INTO challans (id, tenant_id, direction, number, reason, issued_on, party_name, party_location_id, location_id, gallery_name, created_by)
VALUES ('00000000-0000-0000-0000-00000000dca1', '00000000-0000-0000-0000-00000000000a', 'outward', 'DC/1', 'approval', '2026-12-01', 'Meera', '00000000-0000-0000-0000-0000000001a3', '00000000-0000-0000-0000-0000000001a1', 'A', '00000000-0000-0000-0000-0000000000a1');
INSERT INTO challan_items (tenant_id, challan_id, edition_id, position, description, awaited)
SELECT '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000dca1', ('00000000-0000-0000-0000-0000000006a' || n)::uuid, n, 'x', true FROM generate_series(1, 3) n;

SELECT lives_ok($$SELECT pg_temp.move(1, 1, 'intake', now() - interval '2 days')$$, 'a work arrives');
SELECT lives_ok($$SELECT pg_temp.move(1, 2, 'storage', now() - interval '1 day')$$, 'and moves inside');
SELECT results_eq($$SELECT name, here FROM current_locations WHERE edition_id = '00000000-0000-0000-0000-0000000006a1'$$, $$VALUES ('Store', true)$$, 'its place is where the last move took it');
SELECT throws_ok($$SELECT pg_temp.move(1, 3, 'delivery')$$, '23514', 'movement_needs_challan', 'it does not leave unsold without a challan');
SELECT throws_ok($$SELECT pg_temp.move(1, 3, 'correction')$$, '23514', 'movement_needs_challan', 'not as a correction either');
SELECT lives_ok($$SELECT pg_temp.move(1, 3, 'delivery', now(), '00000000-0000-0000-0000-00000000dca1')$$, 'with a challan it does');
SELECT is((SELECT here FROM current_locations WHERE edition_id = '00000000-0000-0000-0000-0000000006a1'), false, 'and is then out');

INSERT INTO invoices (id, tenant_id, contact_id, kind, location_id, fy, buyer_name, taxable_minor, created_by)
VALUES ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a1', 'tax_invoice', '00000000-0000-0000-0000-0000000001a1', '2026-27', 'x', 1000, '00000000-0000-0000-0000-0000000000a1');
INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, description, unit_minor, artwork_id, edition_id, open_sale)
VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000f001', 1, 'x', 1000, '00000000-0000-0000-0000-0000000005a2', '00000000-0000-0000-0000-0000000006a2', true);
SELECT throws_ok($$SELECT pg_temp.move(2, 3, 'delivery')$$, '23514', 'movement_needs_challan', 'a draft invoice is no sale');
UPDATE invoices SET status = 'issued', number = 'T/1', issued_at = now(), supplier_name = 'A', buyer_tax_id_kind = 'declaration' WHERE id = '00000000-0000-0000-0000-00000000f001';
SELECT lives_ok($$SELECT pg_temp.move(2, 3, 'delivery')$$, 'a sold work goes with its invoice');

CREATE FUNCTION pg_temp.state() RETURNS text LANGUAGE sql AS $$ SELECT status FROM challans WHERE id = '00000000-0000-0000-0000-00000000dca1' $$;
UPDATE challan_items SET awaited = false, returned_on = '2026-12-05' WHERE challan_id = '00000000-0000-0000-0000-00000000dca1' AND position = 1;
SELECT is(pg_temp.state(), 'part_returned', 'one back of three');
UPDATE challan_items SET awaited = false, invoice_id = '00000000-0000-0000-0000-00000000f001' WHERE challan_id = '00000000-0000-0000-0000-00000000dca1' AND position = 2;
UPDATE challan_items SET awaited = false, returned_on = '2026-12-05' WHERE challan_id = '00000000-0000-0000-0000-00000000dca1' AND position = 3;
SELECT is(pg_temp.state(), 'closed', 'all back or sold');
UPDATE challan_items SET awaited = false, returned_on = NULL, invoice_id = '00000000-0000-0000-0000-00000000f001' WHERE challan_id = '00000000-0000-0000-0000-00000000dca1';
SELECT is(pg_temp.state(), 'converted', 'all sold');
UPDATE challan_items SET awaited = true, invoice_id = NULL WHERE challan_id = '00000000-0000-0000-0000-00000000dca1';
SELECT is(pg_temp.state(), 'open', 'and open again when the sale is credited');
SELECT throws_ok($$UPDATE challan_items SET returned_on = now() WHERE challan_id = '00000000-0000-0000-0000-00000000dca1' AND position = 1$$, '23514', NULL, 'a work is not back and awaited at once');
SELECT throws_ok($$UPDATE challans SET e_way_bill = '123' WHERE id = '00000000-0000-0000-0000-00000000dca1'$$, '23514', NULL, 'an e-way bill number has 12 digits');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT throws_ok($$UPDATE challans SET party_name = 'Other'$$, '42501', NULL, 'the app cannot rewrite a challan');
SELECT throws_ok($$UPDATE challan_items SET value_minor = 1$$, '42501', NULL, 'nor its works');
SELECT throws_ok($$DELETE FROM movements$$, '42501', NULL, 'nor erase a move');
SELECT is((SELECT count(*)::int FROM current_locations), 2, 'the gallery sees its places');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is((SELECT count(*)::int FROM current_locations) + (SELECT count(*)::int FROM challans) + (SELECT count(*)::int FROM challan_items), 0, 'another gallery sees none');
SELECT * FROM finish();
ROLLBACK;
