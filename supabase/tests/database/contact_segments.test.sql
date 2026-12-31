-- S-CRM-01: segments beside the inventory's views, and what a contact last said about news, also when staff noted it.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(14);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000001a1', 'staff@segments.test'), ('00000000-0000-0000-0000-0000000001a2', 'one@segments.test'), ('00000000-0000-0000-0000-0000000001a3', 'two@segments.test');
INSERT INTO tenants (id, name, slug, status) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'segments-a', 'active'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'segments-b', 'active');
-- One: an account, with an older record merged into theirs. Two: another account's record merged into the same contact.
INSERT INTO contacts (id, tenant_id, user_id, full_name, merged_into) VALUES
    ('00000000-0000-0000-0000-0000000003a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000001a2', 'One', NULL),
    ('00000000-0000-0000-0000-0000000003a2', '00000000-0000-0000-0000-00000000000a', NULL, 'One, older', '00000000-0000-0000-0000-0000000003a1'),
    ('00000000-0000-0000-0000-0000000003a3', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000001a3', 'Two', '00000000-0000-0000-0000-0000000003a1');
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);

SELECT lives_ok($$INSERT INTO saved_views (id, tenant_id, user_id, name, query, page) VALUES (gen_random_uuid(), app_tenant(), app_user(), 'Pune', 'q=x', 'inventory'), (gen_random_uuid(), app_tenant(), app_user(), 'Pune', 'tag=pune', 'contacts')$$, 'a view and a segment may share a name');
SELECT throws_ok($$INSERT INTO saved_views (id, tenant_id, user_id, name, query, page) VALUES (gen_random_uuid(), app_tenant(), app_user(), 'PUNE', '', 'contacts')$$, '23505', NULL, 'two segments may not');
SELECT throws_ok($$INSERT INTO saved_views (id, tenant_id, user_id, name, query, page) VALUES (gen_random_uuid(), app_tenant(), app_user(), 'X', '', 'invoices')$$, '23514', NULL, 'only pages that keep views');

SELECT is(contact_news('00000000-0000-0000-0000-0000000003a1'), '{}'::text[], 'no news before a yes');
INSERT INTO consents (id, tenant_id, contact_id, purpose, action, notice_version, source, at) VALUES (gen_random_uuid(), app_tenant(), '00000000-0000-0000-0000-0000000003a2', 'email_marketing', 'granted', 'staff-1.0', 'in_person', now() - interval '3 days');
SELECT is(contact_news('00000000-0000-0000-0000-0000000003a1'), '{email_marketing}'::text[], 'what staff noted on the older record counts');
INSERT INTO consents (id, tenant_id, subject_user_id, contact_id, purpose, action, notice_version, source, at) VALUES (gen_random_uuid(), app_tenant(), '00000000-0000-0000-0000-0000000001a3', '00000000-0000-0000-0000-0000000003a3', 'whatsapp_marketing', 'granted', 'enq-1.0', 'privacy_page', now() - interval '2 days');
SELECT is(contact_news('00000000-0000-0000-0000-0000000003a1'), '{email_marketing}'::text[], 'what another account said does not');

SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a2', true);
SELECT is((SELECT array[email_marketing, whatsapp_marketing] FROM my_galleries()), array[true, false], 'the person sees it on their privacy page');
SELECT is((SELECT count(*)::int FROM jsonb_array_elements(my_data()->'consents')), 1, 'and it is in the copy of their data');
SELECT ok(set_marketing('00000000-0000-0000-0000-0000000003a1', 'email_marketing', false, 'enq-1.0'), 'they take it back');
SELECT is((SELECT email_marketing FROM my_galleries()), false, 'which is remembered');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
SELECT is(contact_news('00000000-0000-0000-0000-0000000003a1'), '{}'::text[], 'and the gallery may send no more');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is(contact_news('00000000-0000-0000-0000-0000000003a3'), '{}'::text[], 'another gallery learns nothing');
RESET ROLE;
SELECT ok(NOT has_function_privilege('anon', 'contact_news(uuid)', 'EXECUTE'), 'nor does a visitor');
SELECT ok(NOT has_function_privilege('authenticated', 'contact_news(uuid)', 'EXECUTE'), 'nor someone signed in, directly');
SELECT * FROM finish();
ROLLBACK;
