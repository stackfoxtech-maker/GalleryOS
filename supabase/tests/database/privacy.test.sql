-- Privacy centre (S-ACC-08): taking details back, deleting an account, and which emails come when.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(47);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000001a1', 'one@privacy.test'), ('00000000-0000-0000-0000-0000000001a2', 'two@privacy.test'), ('00000000-0000-0000-0000-0000000001a3', 'owner@privacy.test');
INSERT INTO auth.sessions (id, user_id, user_agent, created_at) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-0000000001a1', 'Mozilla/5.0 (Windows) Chrome/1', now());
INSERT INTO tenants (id, name, slug, status) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'active'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'test-gallery-b', 'active');
INSERT INTO locations (id, tenant_id, name, kind) VALUES ('00000000-0000-0000-0000-00000000001a', '00000000-0000-0000-0000-00000000000a', 'Main', 'gallery');
INSERT INTO memberships (id, tenant_id, user_id, status) VALUES ('00000000-0000-0000-0000-0000000002a3', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000001a3', 'active');
-- Person one: at gallery A, where an older record was merged into theirs and has an invoice; and at gallery B.
INSERT INTO contacts (id, tenant_id, user_id, full_name, email, phone, tags, merged_into) VALUES
    ('00000000-0000-0000-0000-0000000003a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000001a1', 'Person One', 'one@privacy.test', '+91 1', '{vip}', NULL),
    ('00000000-0000-0000-0000-0000000003a2', '00000000-0000-0000-0000-00000000000a', NULL, 'P. One', 'old@privacy.test', NULL, '{}', '00000000-0000-0000-0000-0000000003a1'),
    ('00000000-0000-0000-0000-0000000003b1', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000001a1', 'Person One', 'one@privacy.test', '+91 1', '{vip}', NULL),
    ('00000000-0000-0000-0000-0000000003b2', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000001a2', 'Person Two', 'two@privacy.test', NULL, '{vip}', NULL);
INSERT INTO threads (id, tenant_id, user_id, contact_id) SELECT id, tenant_id, user_id, id FROM contacts WHERE user_id IS NOT NULL AND tenant_id IN ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b');
INSERT INTO messages (id, tenant_id, thread_id, from_gallery, author_id, body) SELECT id, tenant_id, id, false, user_id, 'Hello' FROM threads WHERE user_id IN ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-0000000001a2');
INSERT INTO enquiries (id, tenant_id, contact_id, channel, message, sender_name, sender_email, message_id) SELECT id, tenant_id, id, 'network', 'Hello', full_name, email, id FROM contacts WHERE user_id IN ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-0000000001a2');
INSERT INTO activities (id, tenant_id, contact_id, kind, body, created_by) SELECT gen_random_uuid(), tenant_id, id, 'note', 'Rich', '00000000-0000-0000-0000-0000000001a3' FROM contacts WHERE user_id IN ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-0000000001a2');
INSERT INTO audit_log (id, tenant_id, actor_id, action, entity, entity_id, diff) SELECT id, tenant_id, NULL, 'contact.create', 'contact', id, jsonb_build_object('email', email) FROM contacts WHERE email LIKE '%@privacy.test';
INSERT INTO invoices (id, tenant_id, contact_id, kind, location_id, fy, buyer_name, created_by) VALUES
    ('00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000003a2', 'quote', '00000000-0000-0000-0000-00000000001a', '2026-27', 'P. One', '00000000-0000-0000-0000-0000000001a3'),
    ('00000000-0000-0000-0000-0000000004a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000003a1', 'quote', '00000000-0000-0000-0000-00000000001a', '2026-27', 'Person One', '00000000-0000-0000-0000-0000000001a3');
INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, description, unit_minor) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000004a1', 1, 'One', 1000);
UPDATE invoices SET taxable_minor = 1000 WHERE id = '00000000-0000-0000-0000-0000000004a1';
UPDATE invoices SET status = 'issued', number = 'Q/1', issued_at = now(), supplier_name = 'A' WHERE id = '00000000-0000-0000-0000-0000000004a1';

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);

SELECT results_eq('SELECT gallery, email, email_marketing, kept FROM my_galleries()', $$VALUES ('Gallery A', 'one@privacy.test', false, ARRAY['invoices and quotes']), ('Gallery B', 'one@privacy.test', false, NULL)$$, 'a person sees who has their details, and what a merged record makes a gallery keep');
SELECT ok(set_marketing('00000000-0000-0000-0000-0000000003b1', 'email_marketing', true, 'news-1.0'), 'they allow one gallery to send news');
SELECT ok(set_marketing('00000000-0000-0000-0000-0000000003b1', 'email_marketing', true, 'news-1.0'), 'twice is once');
SELECT ok(NOT set_marketing('00000000-0000-0000-0000-0000000003b2', 'email_marketing', true, 'news-1.0'), 'but not for someone else');
SELECT ok(NOT take_back('00000000-0000-0000-0000-0000000003b2'), 'nor take back what is not theirs');
SELECT throws_ok($$SELECT set_marketing('00000000-0000-0000-0000-0000000003b1', 'anything', true, 'x')$$, '23514', NULL, 'a purpose has to be known');
SELECT is(jsonb_array_length(my_data()->'messages'), 2, 'the copy of their data has their messages');
SELECT is(my_data()->'account'->0->>'email', 'one@privacy.test', 'and their account');
SELECT ok(my_data()::text NOT LIKE '%two@privacy.test%' AND my_data()::text NOT LIKE '%Rich%', 'and nothing about others, or a gallery''s own notes');
SELECT throws_ok($$SELECT start_erasure('00000000-0000-0000-0000-0000000003b2')$$, '42501', NULL, 'the steps behind it cannot be called alone');
SELECT throws_ok($$SELECT erase_account('00000000-0000-0000-0000-0000000001a2')$$, '42501', NULL, 'nor for another account');
SELECT throws_ok($$SELECT wipe_contact(ARRAY['00000000-0000-0000-0000-0000000003b2']::uuid[])$$, '42501', NULL, 'nor for another contact');
SELECT throws_ok($$INSERT INTO account_deletions (user_id) VALUES ('00000000-0000-0000-0000-0000000001a2')$$, '42501', NULL, 'nobody deletes someone else''s account');
SELECT throws_ok($$INSERT INTO account_deletions (user_id, due_at) VALUES (app_user(), now())$$, '42501', NULL, 'or skips the week');

SELECT ok(take_back('00000000-0000-0000-0000-0000000003b1'), 'they take their details back from gallery B');
SELECT ok(take_back('00000000-0000-0000-0000-0000000003b1'), 'twice is once');
SELECT ok(NOT set_marketing('00000000-0000-0000-0000-0000000003b1', 'email_marketing', true, 'news-1.0'), 'after that there is nothing to allow');
SELECT is_empty('SELECT 1 FROM threads WHERE left_at IS NULL AND tenant_id = ''00000000-0000-0000-0000-00000000000b''', 'the conversation is closed at once');
SELECT ok(take_back('00000000-0000-0000-0000-0000000003a1'), 'and from gallery A');
RESET ROLE;
SELECT results_eq($$SELECT purpose, action FROM consents WHERE contact_id = '00000000-0000-0000-0000-0000000003b1' ORDER BY purpose, action$$, $$VALUES ('email_marketing', 'granted'), ('email_marketing', 'withdrawn'), ('enquiry_contact_share', 'withdrawn')$$, 'every yes and no is on record');
SELECT is((SELECT count(*)::int FROM outbox WHERE type = 'consent.withdrawn' AND tenant_id = '00000000-0000-0000-0000-00000000000b'), 1, 'the gallery is told once');
SELECT is((SELECT count(*)::int FROM contacts WHERE erasure_requested_at IS NOT NULL AND tenant_id = '00000000-0000-0000-0000-00000000000a'), 2, 'merged records go together');

-- Before the day is over they write again to gallery B.
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT share_again();
SELECT is((SELECT erasure_requested_at FROM contacts WHERE id = '00000000-0000-0000-0000-0000000003b1'), NULL, 'sharing again stops it');
SELECT set_config('app.tenant_id', '', true);
SELECT take_back('00000000-0000-0000-0000-0000000003b1');
SELECT tend_privacy();
SELECT is((SELECT full_name FROM contacts WHERE id = '00000000-0000-0000-0000-0000000003b1'), 'Person One', 'nothing is erased within a day, so the gallery''s email can say who');

UPDATE contacts SET erasure_requested_at = now() - interval '25 hours' WHERE erasure_requested_at IS NOT NULL AND tenant_id IN ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b');
SELECT tend_privacy(); SELECT tend_privacy();
SELECT results_eq($$SELECT full_name, email, phone, tags, user_id, erased_at IS NOT NULL FROM contacts WHERE id = '00000000-0000-0000-0000-0000000003b1'$$, $$VALUES ('Deleted contact', NULL::text, NULL::text, '{}'::text[], NULL::uuid, true)$$, 'then the contact is empty');
SELECT results_eq($$SELECT full_name, email, tags, erased_at FROM contacts WHERE id = '00000000-0000-0000-0000-0000000003a1'$$, $$VALUES ('Person One', 'one@privacy.test', '{}'::text[], NULL::timestamptz)$$, 'where a document has to be kept, name and contact details stay and the rest goes');
SELECT is_empty($$SELECT 1 FROM threads WHERE user_id = '00000000-0000-0000-0000-0000000001a1' UNION ALL SELECT 1 FROM messages WHERE author_id = '00000000-0000-0000-0000-0000000001a1'$$, 'the conversations are gone');
SELECT is((SELECT count(*)::int FROM enquiries WHERE contact_id IN ('00000000-0000-0000-0000-0000000003a1', '00000000-0000-0000-0000-0000000003b1') AND sender_email IS NULL AND message LIKE 'Deleted%'), 2, 'enquiries only count');
SELECT is((SELECT count(*)::int FROM activities WHERE tenant_id IN ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')), 1, 'notes about them are gone, not those about others');
SELECT is((SELECT count(*)::int FROM audit_log WHERE entity = 'contact' AND diff = '{"erased": true}' AND entity_id IN (SELECT id FROM contacts WHERE tenant_id IN ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b'))), 3, 'the log keeps that something was changed, not what it said');
SELECT is((SELECT buyer_name FROM invoices WHERE id = '00000000-0000-0000-0000-0000000004a2'), 'Deleted contact', 'a draft forgets the buyer');
SELECT is((SELECT buyer_name FROM invoices WHERE id = '00000000-0000-0000-0000-0000000004a1'), 'P. One', 'an issued document does not');
SELECT is((SELECT email FROM contacts WHERE id = '00000000-0000-0000-0000-0000000003b2'), 'two@privacy.test', 'nobody else is touched');
SELECT throws_ok($$UPDATE audit_log SET diff = '{"x": 1}' WHERE entity_id = '00000000-0000-0000-0000-0000000003b2'$$, '23514', NULL, 'the log takes no other change');
SELECT throws_ok($$UPDATE audit_log SET diff = '{"erased": true}', action = 'x' WHERE entity_id = '00000000-0000-0000-0000-0000000003b2'$$, '23514', NULL, 'not even with it');

-- The account.
INSERT INTO account_deletions (user_id) VALUES ('00000000-0000-0000-0000-0000000001a2'), ('00000000-0000-0000-0000-0000000001a3');
INSERT INTO boards (id, user_id, name) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-0000000001a2', 'Hall');
SELECT tend_privacy();
SELECT is((SELECT email FROM users WHERE id = '00000000-0000-0000-0000-0000000001a2'), 'two@privacy.test', 'an account stays for its week');
UPDATE account_deletions SET due_at = now() WHERE user_id IN ('00000000-0000-0000-0000-0000000001a2', '00000000-0000-0000-0000-0000000001a3');
SELECT tend_privacy();
SELECT results_eq($$SELECT email, display_name FROM users WHERE id = '00000000-0000-0000-0000-0000000001a2'$$, $$VALUES (NULL::text, 'Deleted person')$$, 'then it is empty');
SELECT is((SELECT email FROM auth.users WHERE id = '00000000-0000-0000-0000-0000000001a2'), NULL, 'also for signing in');
SELECT is_empty($$SELECT 1 FROM boards WHERE user_id = '00000000-0000-0000-0000-0000000001a2'$$, 'with everything they kept');
SELECT isnt((SELECT erasure_requested_at FROM contacts WHERE id = '00000000-0000-0000-0000-0000000003b2'), NULL, 'and the galleries lose their details too');
SELECT is((SELECT email FROM users WHERE id = '00000000-0000-0000-0000-0000000001a3'), 'owner@privacy.test', 'someone who still works at a gallery is not deleted');
SELECT lives_ok($$INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), 'two@privacy.test')$$, 'the same address can start again');

-- Emails.
SELECT is((SELECT wake IS NULL FROM mail_choices(ARRAY['owner@privacy.test'], 'messages')), true, 'messages come at any hour unless someone asks otherwise');
INSERT INTO mail_settings (user_id, muted, quiet_from, quiet_until, timezone) SELECT '00000000-0000-0000-0000-0000000001a3', '{enquiries}', (now() AT TIME ZONE 'Asia/Tokyo' - interval '1 hour')::time, (now() AT TIME ZONE 'Asia/Tokyo' + interval '1 hour')::time, 'Asia/Tokyo';
SELECT is((SELECT wake FROM mail_choices(ARRAY['owner@privacy.test'], 'reminders')), now() + interval '1 hour', 'a reminder waits until the quiet hours end, in the person''s own time');
SELECT results_eq($$SELECT muted, wake FROM mail_choices(ARRAY['owner@privacy.test'], 'enquiries')$$, 'VALUES (true, NULL::timestamptz)', 'an email they turned off is off');
SELECT mute_mail('00000000-0000-0000-0000-0000000001a3', 'reminders'); SELECT mute_mail('00000000-0000-0000-0000-0000000001a3', 'reminders');
SELECT is((SELECT muted FROM mail_settings WHERE user_id = '00000000-0000-0000-0000-0000000001a3'), '{enquiries,reminders}'::text[], 'the link in an email turns off one more kind');
SELECT is((SELECT count(*)::int FROM pg_class WHERE relname IN ('account_deletions','mail_settings') AND relrowsecurity AND relforcerowsecurity), 2, 'both tables keep people apart');
SELECT * FROM finish();
ROLLBACK;
