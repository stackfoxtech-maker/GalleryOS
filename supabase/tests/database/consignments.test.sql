-- Agreements: fixed once sent, one per work and day, no consigned sale without one (S-CSG-01), reminders once each.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(25);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO locations (id, tenant_id, name, kind) VALUES ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000000a', 'Main', 'gallery');
INSERT INTO contacts (id, tenant_id, full_name) VALUES ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-00000000000a', 'Asha');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, ownership, status)
SELECT ('00000000-0000-0000-0000-0000000005a' || n)::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000004a1', 'A-' || n, 'csg-test-' || n, 'Work ' || n, 'consigned', 'available' FROM generate_series(1, 3) n;

CREATE FUNCTION pg_temp.csg(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-0000-0000-00000000c5' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
-- An agreement for one work, from and to so many days from today.
CREATE FUNCTION pg_temp.make(n int, work int, from_day int, to_day int) RETURNS void LANGUAGE sql AS $$
    INSERT INTO consignments (id, tenant_id, reference, artist_id, party_name, starts_on, ends_on, artist_share_bps, terms, created_by)
    VALUES (pg_temp.csg(n), '00000000-0000-0000-0000-00000000000a', 'CSG-' || n, '00000000-0000-0000-0000-0000000004a1', 'Asha', pg_temp.today() + from_day, pg_temp.today() + to_day, 5000, '{}', '00000000-0000-0000-0000-0000000000a1');
    INSERT INTO consignment_items (tenant_id, consignment_id, artwork_id) VALUES ('00000000-0000-0000-0000-00000000000a', pg_temp.csg(n), ('00000000-0000-0000-0000-0000000005a' || work)::uuid) $$;
CREATE FUNCTION pg_temp.send(n int) RETURNS void LANGUAGE sql AS $$
    UPDATE consignments SET status = 'sent', document = '{}', document_sha256 = sha256('{}'), sent_at = now() WHERE id = pg_temp.csg(n) $$;
CREATE FUNCTION pg_temp.sign(n int) RETURNS void LANGUAGE sql AS $$
    UPDATE consignments SET status = 'signed', signed_at = now(), signed_name = 'Asha', signed_method = 'link' WHERE id = pg_temp.csg(n) $$;
CREATE FUNCTION pg_temp.sell(n int, work int, agreement uuid) RETURNS void LANGUAGE sql AS $$
    INSERT INTO invoices (id, tenant_id, contact_id, kind, location_id, fy, buyer_name, taxable_minor, created_by)
    VALUES (('00000000-0000-0000-0000-00000000f00' || n)::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a1', 'tax_invoice', '00000000-0000-0000-0000-0000000001a1', '2026-27', 'x', 1000, '00000000-0000-0000-0000-0000000000a1');
    INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, description, unit_minor, artwork_id, consignment_id)
    VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', ('00000000-0000-0000-0000-00000000f00' || n)::uuid, 1, 'x', 1000, ('00000000-0000-0000-0000-0000000005a' || work)::uuid, agreement);
    UPDATE invoices SET status = 'issued', number = 'T/' || n, issued_at = now(), supplier_name = 'A', buyer_tax_id_kind = 'declaration' WHERE id = ('00000000-0000-0000-0000-00000000f00' || n)::uuid $$;

SELECT pg_temp.make(1, 1, -10, 25), pg_temp.make(2, 1, 20, 90), pg_temp.make(3, 1, 26, 90), pg_temp.make(4, 2, -90, -1), pg_temp.make(5, 3, 0, 5);
SELECT throws_ok($$SELECT pg_temp.sell(1, 1, NULL)$$, '23514', 'no_active_agreement', 'a consigned work is not sold on a draft agreement');
SELECT pg_temp.send(n) FROM generate_series(1, 5) n;
SELECT throws_ok($$UPDATE consignments SET artist_share_bps = 1 WHERE id = pg_temp.csg(1)$$, '23514', 'agreement_is_fixed', 'what was sent does not change');
SELECT throws_ok($$UPDATE consignments SET status = 'draft', document = NULL, document_sha256 = NULL WHERE id = pg_temp.csg(1)$$, '23514', 'agreement_needs_new_version', 'taking it back makes a new version');
SELECT throws_ok($$DELETE FROM consignment_items WHERE consignment_id = pg_temp.csg(1)$$, '23514', 'agreement_is_fixed', 'nor do its works');
SELECT throws_ok($$DELETE FROM consignments WHERE id = pg_temp.csg(1)$$, '23514', 'agreement_is_fixed', 'and it cannot be deleted');
SELECT is(active_agreement('00000000-0000-0000-0000-0000000005a1'), NULL, 'sent is not signed');
SELECT lives_ok($$SELECT pg_temp.sign(1)$$, 'it can be signed');
SELECT is(active_agreement('00000000-0000-0000-0000-0000000005a1'), pg_temp.csg(1), 'and then covers its work');
SELECT is(active_agreement('00000000-0000-0000-0000-0000000005a1', pg_temp.today() + 25), pg_temp.csg(1), 'to the last day');
SELECT is(active_agreement('00000000-0000-0000-0000-0000000005a1', pg_temp.today() + 26), NULL, 'and no longer');
SELECT throws_ok($$UPDATE consignments SET document = '{"x":1}' WHERE id = pg_temp.csg(1)$$, '23514', 'agreement_is_fixed', 'what was signed stays');
SELECT throws_ok($$UPDATE consignments SET status = 'draft', signed_at = NULL, signed_name = NULL, signed_method = NULL WHERE id = pg_temp.csg(1)$$, '23514', 'agreement_is_signed', 'and stays signed');
SELECT throws_ok($$SELECT pg_temp.sign(2)$$, '23514', 'work_on_another_agreement', 'a work is not on two agreements on one day');
SELECT lives_ok($$SELECT pg_temp.sign(3)$$, 'a renewal from the day after is fine');

SELECT throws_ok($$SELECT pg_temp.sell(1, 1, NULL)$$, '23514', 'no_active_agreement', 'the invoice must name the agreement');
SELECT throws_ok($$SELECT pg_temp.sell(1, 1, pg_temp.csg(3))$$, '23514', 'no_active_agreement', 'the one that runs today');
SELECT lives_ok($$SELECT pg_temp.sell(1, 1, pg_temp.csg(1))$$, 'and then the work is sold');
SELECT pg_temp.sign(4), pg_temp.sign(5);
SELECT throws_ok($$SELECT pg_temp.sell(2, 2, pg_temp.csg(4))$$, '23514', 'no_active_agreement', 'an expired agreement sells nothing');

SELECT results_eq($$SELECT consignment_id, days FROM expiring_agreements() WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$,
    $$VALUES (pg_temp.csg(5), 7), (pg_temp.csg(1), 30)$$, 'reminders for what ends within 7 and 30 days, not for what has ended or is far off');
UPDATE consignments SET reminded_days = 30 WHERE id = pg_temp.csg(1);
UPDATE consignments SET reminded_days = 30 WHERE id = pg_temp.csg(5);
SELECT results_eq($$SELECT consignment_id FROM expiring_agreements() WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, ARRAY[pg_temp.csg(5)], 'one each, and the next one when it is time');
UPDATE consignment_items SET returned_on = pg_temp.today() WHERE consignment_id = pg_temp.csg(5);
SELECT is((SELECT count(*)::int FROM expiring_agreements() WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'), 0, 'none once everything went back');
SELECT is(active_agreement('00000000-0000-0000-0000-0000000005a3'), NULL, 'a returned work is no longer covered');
SELECT throws_ok($$UPDATE consignment_items SET returned_on = NULL WHERE consignment_id = pg_temp.csg(5)$$, '23514', 'agreement_is_fixed', 'a return is recorded once');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is((SELECT count(*)::int FROM consignments) + (SELECT count(*)::int FROM consignment_items), 0, 'another gallery sees none of it');
SELECT is(agreement_gallery('00000000-0000-0000-0000-00000000c501'), '00000000-0000-0000-0000-00000000000a'::uuid, 'a signing link finds its gallery');
SELECT * FROM finish();
ROLLBACK;
