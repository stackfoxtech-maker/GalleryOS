-- S-FIN-03: a locked month takes no more entries, for good.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(9);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
CREATE FUNCTION pg_temp.lock(m date) RETURNS void LANGUAGE sql AS $$ INSERT INTO tax_periods (tenant_id, month, locked_by) VALUES ('00000000-0000-0000-0000-00000000000a', m, '00000000-0000-0000-0000-0000000000a1') $$;
CREATE FUNCTION pg_temp.entry(d date, gallery text DEFAULT 'a') RETURNS void LANGUAGE sql AS $$
    INSERT INTO ledger_entries (id, tenant_id, journal_id, account, debit_minor, source, source_id, entry_on)
    VALUES (gen_random_uuid(), ('00000000-0000-0000-0000-00000000000' || gallery)::uuid, gen_random_uuid(), 'bank', 1, 'payment', gen_random_uuid(), d) $$;
CREATE FUNCTION pg_temp.this_month() RETURNS date LANGUAGE sql AS $$ SELECT date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date $$;

SELECT is(books_open_from('00000000-0000-0000-0000-00000000000a'), '-infinity'::date, 'the books start open');
SELECT throws_ok($$SELECT pg_temp.lock(pg_temp.this_month())$$, '23514', 'month_not_over', 'this month cannot be locked');
SELECT lives_ok($$SELECT pg_temp.lock('2026-01-01')$$, 'one that is over can');
SELECT throws_ok($$SELECT pg_temp.entry('2026-01-31')$$, '23514', 'period_locked', 'then it takes no entry');
SELECT throws_ok($$SELECT pg_temp.entry('2025-06-01')$$, '23514', 'period_locked', 'nor do the months before');
SELECT lives_ok($$SELECT pg_temp.entry(books_open_from('00000000-0000-0000-0000-00000000000a'))$$, 'the next one does');
SELECT lives_ok($$SELECT pg_temp.entry('2026-01-31', 'b')$$, 'and other galleries are not affected');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT throws_ok($$DELETE FROM tax_periods$$, '42501', NULL, 'the API cannot unlock');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is((SELECT count(*)::int FROM tax_periods), 0, 'or see another gallery''s locks');
SELECT * FROM finish();
ROLLBACK;
