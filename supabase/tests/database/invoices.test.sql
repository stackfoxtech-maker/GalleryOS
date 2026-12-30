-- Invoices: what the database refuses whatever the API does (AC-06, AC-16, AC-17, AC-18, INV-R1).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(22);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO locations (id, tenant_id, name, kind) VALUES ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000000a', 'Main', 'gallery');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Asha');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, category, is_resale, export_restriction) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'a-one', 'One', 'available', 'painting', true, 'antiquity');
INSERT INTO editions (id, tenant_id, artwork_id, copy_no) VALUES ('00000000-0000-0000-0000-000000000e01', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000007a1', 1);
INSERT INTO contacts (id, tenant_id, full_name) VALUES ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera');

-- A draft tax invoice with one line of `unit` paise at 5% within the state.
CREATE FUNCTION pg_temp.draft(n int, unit bigint, sold boolean DEFAULT false, supply text DEFAULT 'domestic') RETURNS uuid LANGUAGE sql AS $$
    INSERT INTO invoices (id, tenant_id, contact_id, kind, supply_type, location_id, gstin, fy, buyer_name, place_of_supply, taxable_minor, cgst_minor, sgst_minor, created_by)
    VALUES (('00000000-0000-0000-0000-00000000f0' || lpad(n::text, 2, '0'))::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a1',
            'tax_invoice', supply, '00000000-0000-0000-0000-0000000001a1', '27AAPFU0939F1ZV', '2026-27', 'Meera', '27', unit, unit / 40, unit / 40, '00000000-0000-0000-0000-0000000000a1');
    INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, artwork_id, edition_id, description, hsn, unit_minor, tax_rate_bps, cgst_minor, sgst_minor, open_sale)
    VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', ('00000000-0000-0000-0000-00000000f0' || lpad(n::text, 2, '0'))::uuid, 1,
            CASE WHEN sold THEN '00000000-0000-0000-0000-0000000007a1'::uuid END, CASE WHEN sold THEN '00000000-0000-0000-0000-000000000e01'::uuid END,
            'One', '9701', unit, 500, unit / 40, unit / 40, sold)
    RETURNING invoice_id $$;
CREATE FUNCTION pg_temp.issue(n int, extra text DEFAULT '') RETURNS void LANGUAGE plpgsql AS $$ BEGIN
    EXECUTE format('UPDATE invoices SET status = ''issued'', number = %L, issued_at = now(), supplier_name = ''A'' %s WHERE id = %L',
                   'INV/26-27/' || n, extra, '00000000-0000-0000-0000-00000000f0' || lpad(n::text, 2, '0')); END $$;

SELECT ok(NOT has_table_privilege('app', 'legal_limits', 'UPDATE') AND NOT has_table_privilege('app', 'tax_rates', 'UPDATE'), 'the API cannot edit legal limits or a rate');
SELECT is(legal_limit('pan_required_above'), 20000000::bigint, 'the PAN limit is data');
SELECT throws_ok($$INSERT INTO invoices (id, tenant_id, contact_id, kind, location_id, fy, buyer_name, status, number, issued_at, supplier_name, created_by) VALUES (gen_random_uuid(),
    '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a1', 'quote', '00000000-0000-0000-0000-0000000001a1', '2026-27', 'x', 'issued', 'Q', now(), 'A',
    '00000000-0000-0000-0000-0000000000a1')$$, '23514', 'issue_from_draft_only', 'a document starts as a draft');

SELECT pg_temp.draft(1, 10000000);
SELECT is((SELECT total_minor FROM invoices WHERE id = '00000000-0000-0000-0000-00000000f001'), 10500000::bigint, 'the total is always taxable plus tax');
SELECT throws_ok($$UPDATE invoices SET status = 'issued' WHERE id = '00000000-0000-0000-0000-00000000f001'$$, '23514', NULL, 'no issue without a number');
SELECT lives_ok($$SELECT pg_temp.issue(1)$$, 'a complete draft is issued');
SELECT throws_ok($$UPDATE invoices SET buyer_name = 'Else' WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23514', 'issued_invoice_is_immutable', 'an issued invoice cannot be edited');
SELECT throws_ok($$UPDATE invoices SET status = 'draft' WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23514', 'issued_invoice_is_immutable', 'or reopened');
SELECT throws_ok($$UPDATE invoice_lines SET unit_minor = 1 WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23514', 'issued_invoice_is_immutable', 'nor its lines edited');
SELECT throws_ok($$DELETE FROM invoice_lines WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23514', 'issued_invoice_is_immutable', 'or removed');
SELECT throws_ok($$DELETE FROM invoices WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23514', 'issued_invoice_is_immutable', 'nor the invoice deleted');
SELECT lives_ok($$UPDATE invoices SET status = 'cancelled' WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, 'only its status moves on');

SELECT pg_temp.draft(2, 20000000);
SELECT throws_ok($$SELECT pg_temp.issue(2)$$, '23514', 'pan_required', 'above the limit the buyer''s PAN is needed');
SELECT lives_ok($$SELECT pg_temp.issue(2, ', buyer_tax_id_kind = ''declaration''')$$, 'or the permitted declaration');
SELECT pg_temp.draft(3, 1000);
SELECT throws_ok($$SELECT pg_temp.issue(3, ', cgst_minor = 0')$$, '23514', 'totals_do_not_match_lines', 'totals must be the sum of the lines');
UPDATE invoice_lines SET tax_rate_bps = NULL WHERE invoice_id = '00000000-0000-0000-0000-00000000f003';
SELECT throws_ok($$SELECT pg_temp.issue(3)$$, '23514', 'tax_incomplete', 'a registered seller cannot issue a line without a rate');

SELECT pg_temp.draft(4, 2000000, true, 'export');
SELECT throws_ok($$SELECT pg_temp.issue(4)$$, '23514', 'export_blocked', 'an antiquity cannot be invoiced as an export');
SELECT throws_ok($$SELECT pg_temp.draft(5, 2000000, true)$$, '23505', NULL, 'one copy cannot be on two open invoices');
UPDATE invoices SET supply_type = 'domestic' WHERE id = '00000000-0000-0000-0000-00000000f004';
SELECT pg_temp.issue(4);
SELECT is((SELECT code FROM compliance_flags WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'), 'resale_share_review', 'a resale above the limit raises a review');
UPDATE invoice_lines SET tax_rate_bps = 500 WHERE invoice_id = '00000000-0000-0000-0000-00000000f003';
SELECT throws_ok($$UPDATE invoices SET status = 'issued', number = 'INV/26-27/4', issued_at = now(), supplier_name = 'A'
    WHERE id = '00000000-0000-0000-0000-00000000f003'$$, '23505', NULL, 'two invoices cannot share a number');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is_empty('SELECT 1 FROM invoices UNION ALL SELECT 1 FROM invoice_lines UNION ALL SELECT 1 FROM compliance_flags', 'gallery B sees none of it');
SELECT is((SELECT count(*)::int FROM tax_rates WHERE tenant_id IS NULL), 1, 'suggested rates are visible to every gallery');

SELECT * FROM finish();
ROLLBACK;
