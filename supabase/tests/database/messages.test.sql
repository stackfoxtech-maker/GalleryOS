-- Conversations between a collector and a gallery (S-ACC-04, S-CRM-03).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(38);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000001a1', 'one@messages.test'), ('00000000-0000-0000-0000-0000000001a2', 'two@messages.test'),
    ('00000000-0000-0000-0000-0000000001a3', 'owner@messages.test');
INSERT INTO tenants (id, name, slug, status) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'active'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'test-gallery-b', 'active');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, city, state) VALUES ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'test-a', 'Test A', 'Pune', 'published');
INSERT INTO memberships (id, tenant_id, user_id, status) VALUES ('00000000-0000-0000-0000-0000000002a3', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000001a3', 'active');
INSERT INTO member_roles (tenant_id, membership_id, role_id) SELECT '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000002a3', id FROM roles WHERE code = 'OWN' AND tenant_id IS NULL;
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Artist A');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, published_at) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'test-a-1', 'One', 'available', now());
INSERT INTO contacts (id, tenant_id, user_id, full_name) VALUES ('00000000-0000-0000-0000-0000000003a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000001a1', 'Person One');

GRANT USAGE ON SCHEMA extensions TO app, app_platform;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
GRANT app_platform TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;

-- The person asks, inside the gallery's transaction as the API does it.
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
INSERT INTO threads (id, tenant_id, user_id, contact_id, waiting_since) VALUES ('00000000-0000-0000-0000-0000000009a1', app_tenant(), app_user(), '00000000-0000-0000-0000-0000000003a1', now());
INSERT INTO messages (id, tenant_id, thread_id, from_gallery, author_id, body) VALUES ('00000000-0000-0000-0000-000000000aa1', app_tenant(), '00000000-0000-0000-0000-0000000009a1', false, app_user(), 'Is it framed?');
INSERT INTO enquiries (id, tenant_id, contact_id, artwork_id, channel, message, message_id) VALUES ('00000000-0000-0000-0000-000000000ea1', app_tenant(), '00000000-0000-0000-0000-0000000003a1', '00000000-0000-0000-0000-0000000007a1', 'network', 'Is it framed?', '00000000-0000-0000-0000-000000000aa1');
INSERT INTO message_files (id, tenant_id, message_id, file_name, mime, size, data_enc) VALUES ('00000000-0000-0000-0000-0000000005a1', app_tenant(), '00000000-0000-0000-0000-000000000aa1', 'wall.jpg', 'image/jpeg', 3, 'abc');
SELECT throws_ok($$INSERT INTO threads (id, tenant_id, user_id, contact_id) VALUES (gen_random_uuid(), app_tenant(), app_user(), '00000000-0000-0000-0000-0000000003a1')$$, '23505', NULL, 'a person has one conversation with a gallery');
SELECT is((SELECT sent_today FROM enquiry_target('test-a-1')), 1, 'the daily limit counts messages');

-- The person's side.
SELECT set_config('app.tenant_id', '', true);
SELECT is((SELECT count(*)::int FROM messages), 1, 'the person reads what they wrote');
SELECT is((SELECT gallery FROM thread_info('00000000-0000-0000-0000-0000000009a1')), 'Test A', 'and with whom');
SELECT is((SELECT title FROM message_works(ARRAY['00000000-0000-0000-0000-000000000aa1']::uuid[])), 'One', 'and about which work');
SELECT is_empty('SELECT 1 FROM enquiries', 'but not what the gallery makes of the enquiry');
UPDATE threads SET spam_at = now();
SELECT is((SELECT spam_at FROM threads), NULL, 'and changes nothing from outside the gallery');
SELECT throws_ok($$INSERT INTO messages (id, tenant_id, thread_id, from_gallery, author_id, body) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000009a1', true, app_user(), 'x')$$, '42501', NULL, 'nor writes');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a2', true);
SELECT is_empty('SELECT 1 FROM threads UNION ALL SELECT 1 FROM messages UNION ALL SELECT 1 FROM (SELECT id FROM message_files) f', 'another person sees none of it');
SELECT is_empty($$SELECT 1 FROM thread_info('00000000-0000-0000-0000-0000000009a1')$$, 'not even that there is a conversation');
SELECT is_empty($$SELECT 1 FROM message_works(ARRAY['00000000-0000-0000-0000-000000000aa1']::uuid[])$$, 'or about what');

-- The gallery's side.
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000001a3', true);
SELECT is((SELECT count(*)::int FROM messages), 1, 'the gallery reads it');
SELECT is((SELECT count(file_name)::int FROM message_files), 1, 'with its file');
SELECT is((SELECT person_email FROM message_mail('00000000-0000-0000-0000-000000000aa1')), 'one@messages.test', 'and mail finds the person');
SELECT throws_ok($$UPDATE messages SET body = 'changed'$$, '42501', NULL, 'nobody rewrites a message');
SELECT throws_ok($$DELETE FROM messages$$, '42501', NULL, 'or deletes one');
SELECT ok(has_table_privilege('app', 'message_files', 'SELECT') AND NOT has_table_privilege('app', 'message_files', 'UPDATE,DELETE'), 'the export takes the files, and nobody changes one');
INSERT INTO messages (id, tenant_id, thread_id, from_gallery, author_id, body) VALUES ('00000000-0000-0000-0000-000000000aa2', app_tenant(), '00000000-0000-0000-0000-0000000009a1', true, app_user(), 'It is.');
INSERT INTO reply_templates (id, tenant_id, name, body) VALUES (gen_random_uuid(), app_tenant(), 'Framing', 'Hello {name}');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is_empty('SELECT 1 FROM threads UNION ALL SELECT 1 FROM messages UNION ALL SELECT 1 FROM (SELECT id FROM message_files) f UNION ALL SELECT 1 FROM reply_templates', 'another gallery sees nothing');
SELECT throws_ok($$INSERT INTO messages (id, tenant_id, thread_id, from_gallery, author_id, body) VALUES (gen_random_uuid(), app_tenant(), '00000000-0000-0000-0000-0000000009a1', true, app_user(), 'x')$$, '23503', NULL, 'nor writes into it');

-- A message that waits for a check.
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
INSERT INTO messages (id, tenant_id, thread_id, from_gallery, author_id, body) VALUES ('00000000-0000-0000-0000-000000000aa3', app_tenant(), '00000000-0000-0000-0000-0000000009a1', false, app_user(), 'See https://bad.test');
INSERT INTO enquiries (id, tenant_id, contact_id, channel, message, message_id) VALUES ('00000000-0000-0000-0000-000000000ea3', app_tenant(), '00000000-0000-0000-0000-0000000003a1', 'network', 'See https://bad.test', '00000000-0000-0000-0000-000000000aa3');
SELECT throws_ok($$SELECT hold_message('00000000-0000-0000-0000-000000000aa2', 2, 60)$$, '42501', NULL, 'a person holds back only their own');
SELECT lives_ok($$SELECT hold_message('00000000-0000-0000-0000-000000000aa3', 2, 60)$$, 'a message is held');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a3', true);
SELECT is((SELECT count(*)::int FROM messages), 2, 'the gallery does not read a held message');
SELECT is((SELECT count(*)::int FROM enquiries), 1, 'nor its enquiry');
SELECT is_empty($$SELECT 1 FROM message_mail('00000000-0000-0000-0000-000000000aa3')$$, 'nor by email');
SELECT set_config('app.tenant_id', '', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
SELECT is((SELECT count(*)::int FROM messages), 3, 'its author does');
SELECT is(message_limit('00000000-0000-0000-0000-000000000aa3'), 'held', 'and is told');

-- Reports.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a2', true);
SELECT is(report_content('message', '00000000-0000-0000-0000-000000000aa2', 'spam', NULL, 2, 60), NULL, 'a stranger cannot report a message');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
SELECT is(report_content('message', '00000000-0000-0000-0000-000000000aa1', 'spam', NULL, 2, 60), NULL, 'nor anyone their own');
SELECT isnt(report_content('message', '00000000-0000-0000-0000-000000000aa2', 'spam', NULL, 2, 60), NULL, 'the person reports the gallery''s');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a3', true);
SELECT isnt(report_content('message', '00000000-0000-0000-0000-000000000aa1', 'spam', NULL, 2, 60), NULL, 'and the gallery the person''s');

-- Let through.
SET LOCAL ROLE app_platform;
SELECT set_config('app.tenant_id', '', true);
SELECT is(content_record('message', '00000000-0000-0000-0000-000000000aa3')->>'title', 'Message to Gallery A', 'a moderator reads what it is');
SELECT throws_ok('SELECT 1 FROM messages', '42501', NULL, 'but not every conversation');
DELETE FROM content_limits WHERE target_id = '00000000-0000-0000-0000-000000000aa3';
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT is((SELECT count(*)::int FROM messages), 3, 'a message that was let through arrives');
RESET ROLE;
SELECT is((SELECT count(*)::int FROM outbox WHERE type = 'enquiry.received' AND aggregate_id = '00000000-0000-0000-0000-000000000ea3'), 1, 'and the gallery hears of it');

-- Waiting a day.
UPDATE threads SET waiting_since = now() - interval '25 hours' WHERE id = '00000000-0000-0000-0000-0000000009a1';
SELECT tend_threads(); SELECT tend_threads();
SELECT is((SELECT count(*)::int FROM outbox WHERE type = 'thread.waiting' AND aggregate_id = '00000000-0000-0000-0000-0000000009a1'), 1, 'the managers are reminded once');
UPDATE threads SET left_at = now() WHERE id = '00000000-0000-0000-0000-0000000009a1';
SELECT is((SELECT open FROM thread_info('00000000-0000-0000-0000-0000000009a1')), false, 'the gallery cannot write to a person who left');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
SELECT is((SELECT open FROM thread_info('00000000-0000-0000-0000-0000000009a1')), false, 'and the person sees the same');
SELECT is((SELECT count(*)::int FROM pg_class WHERE relname IN ('threads','messages','message_files','reply_templates') AND relrowsecurity AND relforcerowsecurity), 4, 'every table keeps galleries apart');
SELECT * FROM finish();
ROLLBACK;
