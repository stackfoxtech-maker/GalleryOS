-- S-FIN-01: a statement equals the agreement's formula to the paisa, pays each sale once, and never changes.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(35);

-- round_half_even
SELECT is(share_of(10000000, 6500), 6500000::bigint, '65% of a lakh');
SELECT is(share_of(5, 5000), 2::bigint, '2.5 goes to the even 2');
SELECT is(share_of(15, 5000), 8::bigint, '7.5 goes to the even 8');
SELECT is(share_of(33333, 3333), 11110::bigint, '11109.8889 goes up');
SELECT is(share_of(9007199254740993, 9999), 9006298534815519::bigint, 'exact beyond what a float holds');

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO locations (id, tenant_id, name, kind) VALUES ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000000a', 'Main', 'gallery');
INSERT INTO contacts (id, tenant_id, full_name) VALUES ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-00000000000a', 'Asha');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, ownership)
SELECT ('00000000-0000-0000-0000-0000000005a' || n)::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000004a1', 'A-' || n, 'po-test-' || n, 'Work ' || n, 'available', 'consigned' FROM generate_series(1, 3) n;
INSERT INTO editions (id, tenant_id, artwork_id, copy_no)
SELECT ('00000000-0000-0000-0000-0000000006a' || n)::uuid, '00000000-0000-0000-0000-00000000000a', ('00000000-0000-0000-0000-0000000005a' || n)::uuid, 1 FROM generate_series(1, 3) n;
-- Works 1 and 2: 65% (work 2: 70%), the discount is shared. Work 3: the gallery bears it. Seven days for a return, thirty to pay.
INSERT INTO consignments (id, tenant_id, reference, artist_id, party_name, starts_on, artist_share_bps, terms, created_by)
SELECT ('00000000-0000-0000-0000-00000000c0a' || n)::uuid, '00000000-0000-0000-0000-00000000000a', 'T-' || n, '00000000-0000-0000-0000-0000000004a1', 'Asha', '2020-01-01', 6500,
       jsonb_build_object('discount', CASE n WHEN 1 THEN 'shared' ELSE 'gallery' END, 'return_days', 7, 'pay_days', 30, 'clauses', '[]'::jsonb), '00000000-0000-0000-0000-0000000000a1' FROM generate_series(1, 2) n;
INSERT INTO consignment_items (tenant_id, consignment_id, artwork_id, artist_share_bps) VALUES
    ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000c0a1', '00000000-0000-0000-0000-0000000005a1', NULL),
    ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000c0a1', '00000000-0000-0000-0000-0000000005a2', 7000),
    ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000c0a2', '00000000-0000-0000-0000-0000000005a3', NULL);
UPDATE consignments SET status = 'sent', document = '{}', document_sha256 = '\x00', sent_at = now() WHERE tenant_id = '00000000-0000-0000-0000-00000000000a';
UPDATE consignments SET status = 'signed', signed_at = now(), signed_name = 'Asha', signed_method = 'paper' WHERE tenant_id = '00000000-0000-0000-0000-00000000000a';

-- Each work on its own invoice: ₹1,000.01 less ₹100.
INSERT INTO invoices (id, tenant_id, contact_id, kind, location_id, fy, buyer_name, taxable_minor, created_by)
SELECT ('00000000-0000-0000-0000-00000000f00' || n)::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a1', 'tax_invoice', '00000000-0000-0000-0000-0000000001a1', '2026-27', 'x', 90001, '00000000-0000-0000-0000-0000000000a1' FROM generate_series(1, 3) n;
INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, description, unit_minor, discount_minor, artwork_id, edition_id, open_sale, consignment_id)
SELECT ('00000000-0000-0000-0000-00000000e00' || n)::uuid, '00000000-0000-0000-0000-00000000000a', ('00000000-0000-0000-0000-00000000f00' || n)::uuid, 1, 'x', 100001, 10000, ('00000000-0000-0000-0000-0000000005a' || n)::uuid,
       ('00000000-0000-0000-0000-0000000006a' || n)::uuid, true, active_agreement(('00000000-0000-0000-0000-0000000005a' || n)::uuid) FROM generate_series(1, 3) n;
UPDATE invoices SET status = 'issued', number = 'T/' || right(id::text, 1), issued_at = now(), supplier_name = 'A' WHERE tenant_id = '00000000-0000-0000-0000-00000000000a';

CREATE FUNCTION pg_temp.state(n int) RETURNS text LANGUAGE sql AS $$ SELECT state FROM consigned_sales WHERE line_id = ('00000000-0000-0000-0000-00000000e00' || n)::uuid $$;
CREATE FUNCTION pg_temp.pay(n int, ago int) RETURNS void LANGUAGE sql AS $$
    INSERT INTO payments (id, tenant_id, invoice_id, provider, provider_ref, method, amount_minor, status, captured_at, received_on, receipt_number)
    VALUES (('00000000-0000-0000-0000-00000000d00' || n)::uuid, '00000000-0000-0000-0000-00000000000a', ('00000000-0000-0000-0000-00000000f00' || n)::uuid, 'offline', gen_random_uuid(), 'upi', 90001, 'captured', now(), (now() AT TIME ZONE 'Asia/Kolkata')::date - ago, 'R' || n);
    UPDATE invoices SET status = 'paid' WHERE id = ('00000000-0000-0000-0000-00000000f00' || n)::uuid $$;
CREATE FUNCTION pg_temp.statement(n int, share bigint, adjust bigint DEFAULT 0) RETURNS void LANGUAGE sql AS $$
    INSERT INTO payouts (id, tenant_id, number, artist_id, payee_name, gallery_name, share_minor, adjust_minor, prepared_by)
    VALUES (('00000000-0000-0000-0000-0000000bb00' || n)::uuid, '00000000-0000-0000-0000-00000000000a', 'S/' || n, '00000000-0000-0000-0000-0000000004a1', 'Asha', 'A', share, adjust, '00000000-0000-0000-0000-0000000000a1') $$;
CREATE FUNCTION pg_temp.item(p int, line int, what text, amount bigint) RETURNS void LANGUAGE sql AS $$
    INSERT INTO payout_items (tenant_id, payout_id, position, kind, line_id, description, amount_minor)
    SELECT '00000000-0000-0000-0000-00000000000a', ('00000000-0000-0000-0000-0000000bb00' || p)::uuid, (SELECT count(*) FROM payout_items WHERE payout_id = ('00000000-0000-0000-0000-0000000bb00' || p)::uuid), what, ('00000000-0000-0000-0000-00000000e00' || line)::uuid, 'x', amount $$;
CREATE FUNCTION pg_temp.move(p int, new_status text) RETURNS void LANGUAGE sql AS $$
    UPDATE payouts SET status = new_status, released_by = '00000000-0000-0000-0000-0000000000a1', cancelled_reason = CASE new_status WHEN 'cancelled' THEN 'x' END,
           paid_on = CASE new_status WHEN 'paid' THEN now()::date END, method = CASE new_status WHEN 'paid' THEN 'cheque' END, reference = CASE new_status WHEN 'paid' THEN 'x' END WHERE id = ('00000000-0000-0000-0000-0000000bb00' || p)::uuid $$;

SELECT results_eq($$SELECT base_minor, share_bps, share_minor FROM consigned_sales WHERE tenant_id = '00000000-0000-0000-0000-00000000000a' ORDER BY line_id$$,
    $$VALUES (90001::bigint, 6500, 58501::bigint), (90001, 7000, 63001), (100001, 6500, 65001)$$, 'shared discount, own share and gallery-borne discount, to the paisa');
SELECT is(pg_temp.state(1), 'unpaid', 'nothing is due before the buyer pays');
SELECT pg_temp.pay(1, 6), pg_temp.pay(2, 7), pg_temp.pay(3, 20);
SELECT is(pg_temp.state(1), 'window', 'nor while the work can come back');
SELECT is(pg_temp.state(2), 'due', 'after that it is');
SELECT results_eq($$SELECT due_on, pay_by FROM consigned_sales WHERE line_id = '00000000-0000-0000-0000-00000000e002'$$, $$SELECT d, d + 30 FROM (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d) x$$, 'with the day to pay by');
SELECT is((SELECT array_length(line_ids, 1) FROM newly_due_payouts() WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'), 2, 'both are announced');

INSERT INTO payout_lines (line_id, tenant_id, held_reason, held_by, held_at, notified_at) VALUES ('00000000-0000-0000-0000-00000000e003', '00000000-0000-0000-0000-00000000000a', 'damaged', '00000000-0000-0000-0000-0000000000a1', now(), now());
SELECT is(pg_temp.state(3), 'held', 'a dispute holds it');
SELECT pg_temp.statement(1, 63001);
SELECT throws_ok($$SELECT pg_temp.item(1, 1, 'sale', 58501)$$, '23514', 'sale_not_due', 'a sale goes on a statement only when due');
SELECT throws_ok($$SELECT pg_temp.item(1, 3, 'sale', 65001)$$, '23514', 'sale_not_due', 'and not while held');
SELECT throws_ok($$SELECT pg_temp.item(1, 2, 'sale', 63002)$$, '23514', 'sale_not_due', 'and only for the formula''s amount');
SELECT lives_ok($$SELECT pg_temp.item(1, 2, 'sale', 63001)$$, 'then it does');
SELECT throws_ok($$SELECT pg_temp.item(1, 2, 'sale', 63001)$$, '23514', 'sale_not_due', 'once');
SELECT lives_ok($$SET CONSTRAINTS ALL IMMEDIATE$$, 'the total matches its lines');
SET CONSTRAINTS ALL DEFERRED;
SELECT throws_ok($q$DO $x$ BEGIN PERFORM pg_temp.statement(9, 5); SET CONSTRAINTS ALL IMMEDIATE; END $x$$q$, '23514', 'totals_do_not_match_lines', 'or it is refused');
SELECT throws_ok($$SELECT pg_temp.move(1, 'paid')$$, '23514', 'statement_is_fixed', 'nothing is paid before its release');
SELECT lives_ok($$SELECT pg_temp.move(1, 'released')$$, 'it is released');
SELECT throws_ok($$INSERT INTO payout_items (tenant_id, payout_id, position, kind, description, amount_minor) VALUES ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000bb001', 9, 'adjustment', 'x', 1)$$,
    '23514', 'statement_is_fixed', 'and takes no more lines');
SELECT lives_ok($$SELECT pg_temp.move(1, 'paid')$$, 'and paid');
SELECT throws_ok($$SELECT pg_temp.move(1, 'cancelled')$$, '23514', 'statement_is_fixed', 'which is final');
SELECT is(pg_temp.state(2), 'settled', 'the sale is settled');

-- The buyer gets the money back.
INSERT INTO refunds (id, tenant_id, payment_id, amount_minor, method, refunded_on, reason, request_id) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000d002', 90001, 'upi', now()::date, 'x', gen_random_uuid());
UPDATE invoices SET status = 'issued' WHERE id = '00000000-0000-0000-0000-00000000f002';
SELECT results_eq($$SELECT state, amount_minor FROM consigned_sales WHERE line_id = '00000000-0000-0000-0000-00000000e002'$$, $$VALUES ('reversal', -63001::bigint)$$, 'a refund takes the share back on the next statement');
UPDATE payout_lines SET held_reason = NULL, held_by = NULL, held_at = NULL WHERE tenant_id = '00000000-0000-0000-0000-00000000000a';
SELECT is(pg_temp.state(3), 'due', 'the dispute is over');
SELECT pg_temp.statement(2, 65001 - 63001), pg_temp.item(2, 3, 'sale', 65001), pg_temp.item(2, 2, 'reversal', -63001);
SELECT is(pg_temp.state(3), 'stated', 'both are on the next statement');
UPDATE invoices SET status = 'issued' WHERE id = '00000000-0000-0000-0000-00000000f003';
SELECT throws_ok($$SELECT pg_temp.move(2, 'released')$$, '23514', 'statement_out_of_date', 'which is not released when a sale on it was refunded meanwhile');
SELECT lives_ok($$SELECT pg_temp.move(2, 'cancelled')$$, 'but cancelled');
SELECT is(pg_temp.state(2), 'reversal', 'and its lines wait for another one');
SELECT throws_ok($$SELECT pg_temp.statement(3, 100, -100)$$, '23514', NULL, 'a statement pays something');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT throws_ok($$UPDATE payouts SET share_minor = 1$$, '42501', NULL, 'the API cannot rewrite a statement');
SELECT throws_ok($$UPDATE payout_accounts SET number_last4 = '0000'$$, '42501', NULL, 'nor an account');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is((SELECT count(*)::int FROM payouts) + (SELECT count(*)::int FROM payout_items) + (SELECT count(*)::int FROM consigned_sales), 0, 'another gallery sees none of it');
SELECT * FROM finish();
ROLLBACK;
