-- Payments: cash limit, no overpaying, balanced append-only ledger (AC-15, MG-1).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(22);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO locations (id, tenant_id, name, kind) VALUES ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000000a', 'Main', 'gallery');
INSERT INTO contacts (id, tenant_id, full_name) VALUES ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera'),
    ('00000000-0000-0000-0000-0000000008a2', '00000000-0000-0000-0000-00000000000a', 'Ravi');
INSERT INTO contacts (id, tenant_id, full_name, merged_into) VALUES ('00000000-0000-0000-0000-0000000008a3', '00000000-0000-0000-0000-00000000000a', 'M. Iyer', '00000000-0000-0000-0000-0000000008a1');

CREATE FUNCTION pg_temp.inv(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-0000-0000-00000000f0' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION pg_temp.invoice(n int, unit bigint, buyer int DEFAULT 1, issue boolean DEFAULT true) RETURNS void LANGUAGE sql AS $$
    INSERT INTO invoices (id, tenant_id, contact_id, kind, location_id, fy, buyer_name, taxable_minor, created_by)
    VALUES (pg_temp.inv(n), '00000000-0000-0000-0000-00000000000a', ('00000000-0000-0000-0000-0000000008a' || buyer)::uuid, 'tax_invoice',
            '00000000-0000-0000-0000-0000000001a1', '2026-27', 'x', unit, '00000000-0000-0000-0000-0000000000a1');
    INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, description, unit_minor) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', pg_temp.inv(n), 1, 'x', unit);
    UPDATE invoices SET status = 'issued', number = 'T/' || n, issued_at = now(), supplier_name = 'A', buyer_tax_id_kind = 'declaration' WHERE id = pg_temp.inv(n) AND issue $$;
CREATE FUNCTION pg_temp.pay(p int, n int, amount bigint, how text DEFAULT 'cash', on_day date DEFAULT '2026-12-01', via text DEFAULT 'offline') RETURNS void LANGUAGE sql AS $$
    INSERT INTO payments (id, tenant_id, invoice_id, provider, provider_ref, method, amount_minor, status, captured_at, received_on, receipt_number)
    VALUES (('00000000-0000-0000-0000-00000000a0' || lpad(p::text, 2, '0'))::uuid, '00000000-0000-0000-0000-00000000000a', pg_temp.inv(n), via,
            'test-' || p, how, amount, 'captured', now(), on_day, 'R/' || p) $$;

SELECT pg_temp.invoice(1, 50000000), pg_temp.invoice(2, 50000000), pg_temp.invoice(3, 50000000, 2), pg_temp.invoice(4, 1000, 1, false), pg_temp.invoice(5, 50000000, 3);

SELECT throws_ok($$SELECT pg_temp.pay(1, 1, 20000000)$$, '23514', 'cash_limit', 'cash of exactly the limit is refused');
SELECT lives_ok($$SELECT pg_temp.pay(1, 1, 15000000)$$, 'cash under it is recorded');
SELECT throws_ok($$SELECT pg_temp.pay(2, 2, 5000000)$$, '23514', 'cash_limit', 'the day counts across a buyer''s invoices');
SELECT throws_ok($$SELECT pg_temp.pay(2, 5, 5000000)$$, '23514', 'cash_limit', 'and across records merged into one');
SELECT throws_ok($$SELECT pg_temp.pay(2, 1, 5000000, 'cash', '2026-12-02')$$, '23514', 'cash_limit', 'one invoice counts across days');
SELECT lives_ok($$SELECT pg_temp.pay(2, 2, 4999999)$$, 'a paisa under the limit passes');
SELECT lives_ok($$SELECT pg_temp.pay(3, 3, 15000000)$$, 'another buyer has their own limit');
SELECT lives_ok($$SELECT pg_temp.pay(4, 2, 30000000, 'bank_transfer')$$, 'a bank transfer has none');
SELECT is(invoice_paid(pg_temp.inv(2)), 34999999::bigint, 'what was paid adds up');
SELECT throws_ok($$SELECT pg_temp.pay(5, 2, 15000002, 'upi')$$, '23514', 'more_than_owed', 'nobody pays more than the total');
SELECT throws_ok($$SELECT pg_temp.pay(5, 4, 1000, 'upi')$$, '23514', 'invoice_not_open', 'a draft takes no money');
SELECT lives_ok($$SELECT pg_temp.pay(5, 2, 15000002, 'upi', '2026-12-01', 'razorpay')$$, 'money that already came in online is recorded all the same');
SELECT throws_ok($$SELECT pg_temp.pay(5, 3, 1, 'upi', '2026-12-01', 'razorpay')$$, '23505', NULL, 'and once only');
SELECT throws_ok($$UPDATE payments SET amount_minor = 1 WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23514', 'payment_is_immutable', 'a payment is not edited');
SELECT throws_ok($$UPDATE payments SET status = 'failed' WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23514', 'payment_is_immutable', 'nor undone');

CREATE FUNCTION pg_temp.refund(p int, amount bigint) RETURNS void LANGUAGE sql AS $$
    INSERT INTO refunds (id, tenant_id, payment_id, amount_minor, method, refunded_on, reason, request_id)
    VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', ('00000000-0000-0000-0000-00000000a0' || lpad(p::text, 2, '0'))::uuid, amount, 'cash', '2026-12-01', 'x', gen_random_uuid()) $$;
SELECT lives_ok($$SELECT pg_temp.refund(1, 14000000)$$, 'part of a payment goes back');
SELECT throws_ok($$SELECT pg_temp.refund(1, 1000001)$$, '23514', 'more_than_paid', 'never more than was paid');
SELECT throws_ok($$SELECT pg_temp.pay(6, 1, 5000000, 'cash', '2026-12-03')$$, '23514', 'cash_limit', 'a refund does not make room for more cash');

CREATE FUNCTION pg_temp.journal(debit bigint, credit bigint) RETURNS void LANGUAGE sql AS $$
    INSERT INTO ledger_entries (id, tenant_id, journal_id, account, debit_minor, credit_minor, source, source_id, entry_on)
    SELECT gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000b001', a, d, c, 'payment', '00000000-0000-0000-0000-00000000a001', '2026-12-01'
      FROM (VALUES ('cash', debit, 0::bigint), ('receivable', 0::bigint, credit)) v(a, d, c) $$;
SELECT throws_ok($$SELECT pg_temp.journal(100, 99); SET CONSTRAINTS ALL IMMEDIATE$$, '23514', 'journal_not_balanced', 'a journal that does not balance is refused');
SET CONSTRAINTS ALL DEFERRED;
SELECT lives_ok($$SELECT pg_temp.journal(100, 100); SET CONSTRAINTS ALL IMMEDIATE$$, 'a balanced one is kept');
SELECT ok(NOT has_table_privilege('app', 'ledger_entries', 'UPDATE') AND NOT has_table_privilege('app', 'ledger_entries', 'DELETE')
      AND NOT has_table_privilege('app', 'refunds', 'UPDATE') AND NOT has_table_privilege('app', 'payments', 'DELETE'), 'the API cannot rewrite money');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is((SELECT count(*) FROM payments) + (SELECT count(*) FROM refunds) + (SELECT count(*) FROM ledger_entries), 0::bigint, 'another gallery sees none of it');
SELECT * FROM finish();
ROLLBACK;
