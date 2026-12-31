BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(17);
INSERT INTO auth.users (id, email) VALUES ('0d700000-0000-7000-8000-000000000001', 'rules.owner@example.com'), ('0d700000-0000-7000-8000-000000000002', 'rules.sales@example.com');
UPDATE users SET adult = true WHERE id IN ('0d700000-0000-7000-8000-000000000001', '0d700000-0000-7000-8000-000000000002');
INSERT INTO tenants (id, name, slug) VALUES ('0d700000-0000-7000-8000-0000000000a1', 'Rules', 'rules-test'), ('0d700000-0000-7000-8000-0000000000a2', 'Other', 'rules-other');
INSERT INTO memberships (status, id, tenant_id, user_id) VALUES ('active', '0d700000-0000-7000-8000-0000000000b1', '0d700000-0000-7000-8000-0000000000a1', '0d700000-0000-7000-8000-000000000001'),
    ('active', '0d700000-0000-7000-8000-0000000000b2', '0d700000-0000-7000-8000-0000000000a1', '0d700000-0000-7000-8000-000000000002');
INSERT INTO member_roles (tenant_id, membership_id, role_id) SELECT '0d700000-0000-7000-8000-0000000000a1', '0d700000-0000-7000-8000-0000000000b1', id FROM roles WHERE code = 'OWN' AND tenant_id IS NULL;
INSERT INTO member_roles (tenant_id, membership_id, role_id) SELECT '0d700000-0000-7000-8000-0000000000a1', '0d700000-0000-7000-8000-0000000000b2', id FROM roles WHERE code = 'SAL' AND tenant_id IS NULL;

-- One contact for each reason to stay or go; all four years old.
INSERT INTO contacts (id, tenant_id, full_name, email, created_at)
SELECT ('0d700000-0000-7000-8000-0000000000c' || n)::uuid, '0d700000-0000-7000-8000-0000000000a1', name, name || '@example.com', now() - interval '4 years'
  FROM (VALUES (1, 'quiet'), (2, 'called'), (3, 'news'), (4, 'invoiced'), (5, 'waits'), (6, 'merged-into'), (7, 'stopped-news'), (9, 'followed')) v (n, name);
INSERT INTO contacts (id, tenant_id, full_name, created_at, merged_into) VALUES ('0d700000-0000-7000-8000-0000000000c8', '0d700000-0000-7000-8000-0000000000a1', 'merged', now() - interval '4 years', '0d700000-0000-7000-8000-0000000000c6');
INSERT INTO contacts (id, tenant_id, full_name, created_at) VALUES ('0d700000-0000-7000-8000-0000000000ca', '0d700000-0000-7000-8000-0000000000a2', 'theirs', now() - interval '9 years');
UPDATE contacts SET follow_up_on = current_date + 5 WHERE id = '0d700000-0000-7000-8000-0000000000c9';
SET LOCAL session_replication_role = replica; -- rows without all their parents
INSERT INTO activities (id, tenant_id, contact_id, kind, body, created_at, created_by) VALUES
    (gen_random_uuid(), '0d700000-0000-7000-8000-0000000000a1', '0d700000-0000-7000-8000-0000000000c1', 'note', 'old', now() - interval '3 years 6 months', '0d700000-0000-7000-8000-000000000001'),
    (gen_random_uuid(), '0d700000-0000-7000-8000-0000000000a1', '0d700000-0000-7000-8000-0000000000c2', 'call', 'recent', now() - interval '2 months', '0d700000-0000-7000-8000-000000000001'),
    (gen_random_uuid(), '0d700000-0000-7000-8000-0000000000a1', '0d700000-0000-7000-8000-0000000000c8', 'call', 'before the merge', now() - interval '18 months', '0d700000-0000-7000-8000-000000000001');
INSERT INTO consents (id, tenant_id, contact_id, purpose, action, notice_version, source, at) VALUES
    (gen_random_uuid(), '0d700000-0000-7000-8000-0000000000a1', '0d700000-0000-7000-8000-0000000000c3', 'email_marketing', 'granted', 'news-1.0', 'form', now() - interval '4 years'),
    (gen_random_uuid(), '0d700000-0000-7000-8000-0000000000a1', '0d700000-0000-7000-8000-0000000000c7', 'email_marketing', 'granted', 'news-1.0', 'form', now() - interval '4 years'),
    (gen_random_uuid(), '0d700000-0000-7000-8000-0000000000a1', '0d700000-0000-7000-8000-0000000000c7', 'email_marketing', 'withdrawn', 'news-1.0', 'form', now() - interval '3 years 9 months');
INSERT INTO waitlist (id, tenant_id, artwork_id, contact_id, created_at, added_by) VALUES (gen_random_uuid(), '0d700000-0000-7000-8000-0000000000a1', gen_random_uuid(), '0d700000-0000-7000-8000-0000000000c5', now() - interval '4 years', '0d700000-0000-7000-8000-000000000001');
INSERT INTO invoices (id, tenant_id, contact_id, kind, status, location_id, fy, number, supplier_name, buyer_name, currency, issued_at, created_at, created_by)
    SELECT gen_random_uuid(), '0d700000-0000-7000-8000-0000000000a1', '0d700000-0000-7000-8000-0000000000c4', 'tax_invoice', 'paid', gen_random_uuid(), '2022-23', 'R1', 'G', 'B', 'INR', now() - interval '4 years', now() - interval '4 years', '0d700000-0000-7000-8000-000000000001';
SET LOCAL session_replication_role = origin;

SELECT results_eq($$SELECT c.full_name FROM quiet_contacts('0d700000-0000-7000-8000-0000000000a1') q JOIN contacts c ON c.id = q.contact_id ORDER BY 1$$, ARRAY['merged-into', 'quiet', 'stopped-news'],
    'a call, a planned follow-up, news, an invoice and a wait keep a contact');
SELECT is((SELECT last_at::date FROM quiet_contacts('0d700000-0000-7000-8000-0000000000a1') WHERE contact_id = '0d700000-0000-7000-8000-0000000000c6'), (now() - interval '18 months')::date, 'a merged record counts with its other half');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SELECT set_config('app.tenant_id', '0d700000-0000-7000-8000-0000000000a2', true), set_config('app.user_id', '0d700000-0000-7000-8000-000000000001', true);
SET LOCAL ROLE app;
SELECT is((SELECT count(*)::int FROM my_quiet_contacts()), 1, 'each gallery sees its own');
SELECT throws_ok($$SELECT * FROM quiet_contacts('0d700000-0000-7000-8000-0000000000a1')$$, '42501', NULL, 'and cannot ask for another');
SELECT throws_ok($$INSERT INTO data_rules (tenant_id, contacts_years, contacts_from) VALUES ('0d700000-0000-7000-8000-0000000000a1', 1, current_date)$$, '42501', NULL, 'nor set the rules of another');
RESET ROLE;

INSERT INTO data_rules (tenant_id, copies, copies_for, next_copy_on, contacts_years, contacts_from) VALUES
    ('0d700000-0000-7000-8000-0000000000a1', 'month', '0d700000-0000-7000-8000-000000000002', (now() AT TIME ZONE 'Asia/Kolkata')::date, 3, (now() AT TIME ZONE 'Asia/Kolkata')::date + 1);
SELECT tend_data();
SELECT results_eq($$SELECT requested_by, scheduled, kind, (expires_at - created_at) FROM exports WHERE tenant_id = '0d700000-0000-7000-8000-0000000000a1'$$,
    $$VALUES ('0d700000-0000-7000-8000-000000000001'::uuid, true, 'full', interval '7 days')$$, 'a copy goes to an owner when the one who asked may no longer export');
SELECT is((SELECT count(*)::int FROM outbox WHERE type = 'export.ready' AND tenant_id = '0d700000-0000-7000-8000-0000000000a1'), 1, 'who hears of it');
SELECT is((SELECT next_copy_on FROM data_rules WHERE tenant_id = '0d700000-0000-7000-8000-0000000000a1'), ((now() AT TIME ZONE 'Asia/Kolkata')::date + interval '1 month')::date, 'the next is a month later');
SELECT is((SELECT count(*)::int FROM contacts WHERE tenant_id = '0d700000-0000-7000-8000-0000000000a1' AND erased_at IS NOT NULL), 0, 'nobody is deleted before the day');
SELECT tend_data();
SELECT is((SELECT count(*)::int FROM exports WHERE tenant_id = '0d700000-0000-7000-8000-0000000000a1'), 1, 'one copy, not one every hour');

UPDATE data_rules SET contacts_from = contacts_from - 1;
UPDATE tenants SET status = 'suspended' WHERE id = '0d700000-0000-7000-8000-0000000000a1';
SELECT tend_data();
SELECT is((SELECT count(*)::int FROM contacts WHERE tenant_id = '0d700000-0000-7000-8000-0000000000a1' AND erased_at IS NOT NULL), 0, 'nor in a suspended gallery');
UPDATE tenants SET status = 'active' WHERE id = '0d700000-0000-7000-8000-0000000000a1';
SELECT tend_data();
SELECT results_eq($$SELECT id::text FROM contacts WHERE erased_at IS NOT NULL AND tenant_id = '0d700000-0000-7000-8000-0000000000a1' ORDER BY 1$$,
    ARRAY['0d700000-0000-7000-8000-0000000000c1', '0d700000-0000-7000-8000-0000000000c7'], 'after the day those quiet for three years go, and nobody else');
SELECT is((SELECT email FROM contacts WHERE id = '0d700000-0000-7000-8000-0000000000c1'), NULL, 'with their details');
SELECT is((SELECT count(*)::int FROM activities WHERE contact_id = '0d700000-0000-7000-8000-0000000000c1'), 0, 'and notes');
SELECT is((SELECT count(*)::int FROM audit_log WHERE action = 'contact.expire' AND tenant_id = '0d700000-0000-7000-8000-0000000000a1'), 2, 'the log says so');
SELECT is((SELECT erased_at FROM contacts WHERE id = '0d700000-0000-7000-8000-0000000000ca'), NULL, 'a gallery without the rule keeps everyone');
SELECT throws_ok($$INSERT INTO data_rules (tenant_id, copies) VALUES ('0d700000-0000-7000-8000-0000000000a2', 'week')$$, '23514', NULL, 'a schedule needs a person and a day');
SELECT * FROM finish();
ROLLBACK;
