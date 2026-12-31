-- S-SAL-02, FIN-022: what is owed by instalment, when to remind, and the buyer's private page.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(21);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO locations (id, tenant_id, name, kind) VALUES ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000000a', 'Main', 'gallery');
INSERT INTO contacts (id, tenant_id, full_name, email) VALUES ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera', 'm@people.test');
INSERT INTO tax_settings (tenant_id) VALUES ('00000000-0000-0000-0000-00000000000a');

CREATE FUNCTION pg_temp.today(plus int DEFAULT 0) RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date + plus $$;
CREATE FUNCTION pg_temp.inv(n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-0000-0000-00000000f0' || lpad(n::text, 2, '0'))::uuid $$;
-- An invoice of ₹1,000 due on that day from today, issued 60 days ago; or in the parts given.
CREATE FUNCTION pg_temp.invoice(n int, due int, parts jsonb DEFAULT '[]', issued int DEFAULT -60) RETURNS void LANGUAGE sql AS $$
    INSERT INTO invoices (id, tenant_id, contact_id, kind, location_id, fy, buyer_name, taxable_minor, due_on, schedule, created_by)
    VALUES (pg_temp.inv(n), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a1', 'tax_invoice',
            '00000000-0000-0000-0000-0000000001a1', '2026-27', 'Meera', 100000, pg_temp.today(due), parts, '00000000-0000-0000-0000-0000000000a1');
    INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, description, unit_minor) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', pg_temp.inv(n), 1, 'x', 100000);
    UPDATE invoices SET status = 'issued', number = 'T/' || n, issued_at = now() + issued * interval '1 day', supplier_name = 'A' WHERE id = pg_temp.inv(n) $$;
CREATE FUNCTION pg_temp.pay(n int, amount bigint) RETURNS void LANGUAGE sql AS $$
    INSERT INTO payments (id, tenant_id, invoice_id, provider, provider_ref, method, amount_minor, status, captured_at, received_on, receipt_number)
    VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', pg_temp.inv(n), 'offline', n || '/' || amount, 'upi', amount, 'captured', now(), pg_temp.today(), 'R/' || n || '/' || amount) $$;
CREATE FUNCTION pg_temp.parts(n int) RETURNS text LANGUAGE sql AS $$ SELECT coalesce(string_agg((due_on - pg_temp.today()) || ':' || owed_minor, ' ' ORDER BY due_on), '') FROM receivable_parts WHERE invoice_id = pg_temp.inv(n) $$;
CREATE FUNCTION pg_temp.due(n int) RETURNS text LANGUAGE sql AS $$ SELECT coalesce(string_agg(kind || ' ' || step, ', ' ORDER BY kind), '') FROM due_notices() WHERE invoice_id = pg_temp.inv(n) $$;
CREATE FUNCTION pg_temp.remind(yes boolean) RETURNS void LANGUAGE sql AS $$ UPDATE tax_settings SET remind_buyers = yes WHERE tenant_id = '00000000-0000-0000-0000-00000000000a' $$;

SELECT pg_temp.invoice(1, -1), pg_temp.invoice(2, 30, jsonb_build_array(
    jsonb_build_object('label', 'Deposit', 'due_on', pg_temp.today(-8), 'amount_minor', 40000), jsonb_build_object('label', 'Balance', 'due_on', pg_temp.today(30), 'amount_minor', 60000)));
SELECT is(pg_temp.parts(1), '-1:100000', 'an invoice without a schedule is one payment');
SELECT is(pg_temp.parts(2), '-8:40000 30:60000', 'a schedule is one for each instalment');
SELECT pg_temp.pay(2, 15000);
SELECT is(pg_temp.parts(2), '-8:25000 30:60000', 'money pays the earliest first');
SELECT pg_temp.pay(2, 35000);
SELECT is(pg_temp.parts(2), '30:50000', 'and then the next');
UPDATE invoices SET status = 'paid' WHERE id = pg_temp.inv(2);
SELECT is(pg_temp.parts(2), '', 'a closed invoice owes nothing');

SELECT is(pg_temp.due(1), 'overdue 1', 'the gallery hears of a late payment; the buyer only when reminders are on');
SELECT pg_temp.remind(true);
SELECT is(pg_temp.due(1), 'overdue 1, reminder 1', 'then both do');
INSERT INTO invoice_notices (id, tenant_id, invoice_id, kind, due_on, step) SELECT gen_random_uuid(), tenant_id, invoice_id, kind, due_on, step FROM due_notices() WHERE invoice_id = pg_temp.inv(1);
SELECT is(pg_temp.due(1), '', 'once');
SELECT pg_temp.invoice(3, -20), pg_temp.invoice(4, 3), pg_temp.invoice(5, 3, '[]', 0), pg_temp.invoice(6, -16), pg_temp.invoice(7, -9);
SELECT is(pg_temp.due(3), '', 'a step missed long ago is left out');
SELECT is(pg_temp.due(4), 'reminder -3', 'a payment due in three days');
SELECT is(pg_temp.due(5), '', 'but not on an invoice issued today');
SELECT is(pg_temp.due(6), 'reminder 14', 'two weeks late');
INSERT INTO invoice_quiet (invoice_id, tenant_id) VALUES (pg_temp.inv(6), '00000000-0000-0000-0000-00000000000a');
SELECT is(pg_temp.due(6), '', 'not when they are off for the invoice');
INSERT INTO invoice_notices (id, tenant_id, invoice_id, kind, created_by) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', pg_temp.inv(7), 'reminder', '00000000-0000-0000-0000-0000000000a1');
SELECT is(pg_temp.due(7), '', 'nor just after somebody sent one by hand');
UPDATE tenants SET status = 'suspended' WHERE id = '00000000-0000-0000-0000-00000000000a';
SELECT is(pg_temp.due(4), '', 'nor from a suspended gallery');
UPDATE tenants SET status = 'active' WHERE id = '00000000-0000-0000-0000-00000000000a';

SELECT is(shared_invoice(pg_temp.inv(4)), NULL, 'nothing opens before it was emailed');
SELECT is(shared_invoice(pg_temp.inv(7)) -> 'document' ->> 'number', 'T/7', 'then the buyer''s page does');
SELECT ok(NOT shared_invoice(pg_temp.inv(7)) -> 'document' ?| ARRAY['contact_id','buyer_tax_id_kind','tenant_id','created_by'], 'without what is the gallery''s own');
UPDATE contacts SET erasure_requested_at = now() WHERE id = '00000000-0000-0000-0000-0000000008a1';
SELECT is(shared_invoice(pg_temp.inv(7)) -> 'document', 'null'::jsonb, 'and closes when the buyer asks for their data to be deleted');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SET LOCAL ROLE app;
SELECT is((SELECT count(*) FROM receivable_parts), 0::bigint, 'another gallery sees nothing owed');
SELECT is((SELECT count(*) FROM invoice_notices) + (SELECT count(*) FROM invoice_quiet), 0::bigint, 'and none of the emails');
SELECT * FROM finish();
ROLLBACK;
