-- FIN-013: GST on the margin. The value GST is charged on, which lines may use it, and that an issued one cannot change.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(9);
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SELECT results_eq('SELECT gst_value(100, NULL), gst_value(100, 60), gst_value(100, 130)', 'VALUES (100::bigint, 40::bigint, 0::bigint)', 'the price, the margin, and nothing for a loss');

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'margin-a');
INSERT INTO locations (id, tenant_id, kind, name) VALUES ('00000000-0000-0000-0000-0000000005a0', '00000000-0000-0000-0000-00000000000a', 'gallery', 'Main');
INSERT INTO contacts (id, tenant_id, full_name) VALUES ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Asha');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title) VALUES ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'margin-a-1', 'Dawn');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
SET LOCAL ROLE app;
INSERT INTO tax_settings (tenant_id) VALUES (app_tenant());
SELECT is((SELECT margin_scheme FROM tax_settings), false, 'off until it is switched on');
INSERT INTO invoices (id, tenant_id, contact_id, kind, location_id, fy, buyer_name, created_by) VALUES ('00000000-0000-0000-0000-0000000009a1', app_tenant(), '00000000-0000-0000-0000-0000000008a1', 'quote', '00000000-0000-0000-0000-0000000005a0', '2026-27', 'Meera', app_user());
SELECT throws_ok($$INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, description, unit_minor, purchase_minor) VALUES (gen_random_uuid(), app_tenant(), '00000000-0000-0000-0000-0000000009a1', 0, 'Framing', 100, 60)$$, '23514', NULL, 'not for something that is no work');
SELECT throws_ok($$INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, artwork_id, description, qty, unit_minor, purchase_minor) VALUES (gen_random_uuid(), app_tenant(), '00000000-0000-0000-0000-0000000009a1', 0, '00000000-0000-0000-0000-0000000007a1', 'Dawn', 2, 100, 60)$$, '23514', NULL, 'nor for two at once');
SELECT throws_ok($$INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, artwork_id, description, unit_minor, purchase_minor) VALUES (gen_random_uuid(), app_tenant(), '00000000-0000-0000-0000-0000000009a1', 0, '00000000-0000-0000-0000-0000000007a1', 'Dawn', 100, -1)$$, '23514', NULL, 'nor below zero');
SELECT lives_ok($$INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, artwork_id, description, unit_minor, purchase_minor) VALUES ('00000000-0000-0000-0000-000000000aa1', app_tenant(), '00000000-0000-0000-0000-0000000009a1', 0, '00000000-0000-0000-0000-0000000007a1', 'Dawn', 100, 60)$$, 'one work, with what was paid');
SELECT throws_ok($$UPDATE invoice_lines SET consignment_id = gen_random_uuid()$$, '23514', NULL, 'never a consigned one');
SELECT lives_ok($$UPDATE invoices SET status = 'issued', number = 'QT/26-27/0001', issued_at = now(), supplier_name = 'A', taxable_minor = 100$$, 'issued');
SELECT throws_ok($$UPDATE invoice_lines SET purchase_minor = 10$$, '23514', NULL, 'what was paid cannot change afterwards');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
