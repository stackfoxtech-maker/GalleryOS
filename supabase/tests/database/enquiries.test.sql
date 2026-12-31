-- Contacts, consent and enquiries: tenant walls, append-only consent, and what an enquiry may name.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(11);

INSERT INTO tenants (id, name, slug, status) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a', 'active'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b', 'active'),
    ('00000000-0000-0000-0000-00000000000c', 'Gallery C', 'gallery-c', 'suspended');
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000e1', 'visitor@example.com');
INSERT INTO artists (id, tenant_id, name) VALUES
    ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Asha'),
    ('00000000-0000-0000-0000-0000000006b0', '00000000-0000-0000-0000-00000000000b', 'Bala'),
    ('00000000-0000-0000-0000-0000000006c0', '00000000-0000-0000-0000-00000000000c', 'Chitra');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, published_at) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0',
     'A-1', 'asha-shown', 'Shown', 'sold', now()),
    ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0',
     'A-2', 'asha-draft', 'Unpublished', 'available', NULL),
    ('00000000-0000-0000-0000-0000000007a3', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0',
     'A-3', 'asha-archived', 'Archived', 'archived', now()),
    ('00000000-0000-0000-0000-0000000007b1', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000006b0',
     'B-1', 'bala-work', 'B work', 'available', now()),
    ('00000000-0000-0000-0000-0000000007c1', '00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-0000000006c0',
     'C-1', 'chitra-work', 'C work', 'available', now());
INSERT INTO contacts (id, tenant_id, user_id, full_name, email) VALUES
    ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000e1', 'Vee', 'visitor@example.com'),
    ('00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000e1', 'Vee', 'visitor@example.com');
INSERT INTO threads (id, tenant_id, user_id, contact_id) SELECT id, tenant_id, user_id, id FROM contacts WHERE user_id = '00000000-0000-0000-0000-0000000000e1';
INSERT INTO messages (id, tenant_id, thread_id, from_gallery, author_id, body) SELECT id, tenant_id, id, false, user_id, 'Hello' FROM threads WHERE user_id = '00000000-0000-0000-0000-0000000000e1';
INSERT INTO enquiries (id, tenant_id, contact_id, artwork_id, channel, message, message_id) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a1',
     '00000000-0000-0000-0000-0000000007a1', 'network', 'Is it framed?', '00000000-0000-0000-0000-0000000008a1'),
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000008b1',
     '00000000-0000-0000-0000-0000000007b1', 'network', 'Price?', '00000000-0000-0000-0000-0000000008b1');
INSERT INTO consents (id, tenant_id, subject_user_id, contact_id, purpose, action, notice_version, source) VALUES
    ('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000e1',
     '00000000-0000-0000-0000-0000000008a1', 'enquiry_contact_share', 'granted', 'enq-1.0', 'artwork_page');

SELECT throws_ok($$INSERT INTO enquiries (id, tenant_id, contact_id, channel, message) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008b1', 'network', 'x')$$,
    '23503', NULL, 'an enquiry cannot name another gallery''s contact');
SELECT throws_ok($$INSERT INTO enquiries (id, tenant_id, contact_id, artwork_id, channel, message) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a1',
     '00000000-0000-0000-0000-0000000007b1', 'network', 'x')$$,
    '23503', NULL, 'an enquiry cannot name another gallery''s work');
SELECT throws_ok($$UPDATE consents SET action = 'withdrawn'$$, NULL, NULL, 'consent history cannot be changed');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;

-- The visitor, signed in, outside any gallery.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000e1', true);
SELECT is((SELECT tenant_id FROM enquiry_target('asha-shown')), '00000000-0000-0000-0000-00000000000a'::uuid,
          'a published work names its gallery, even when sold');
SELECT is((SELECT sent_today FROM enquiry_target('asha-shown')), 2, 'enquiries sent today count across galleries');
SELECT is_empty($$SELECT * FROM enquiry_target('asha-draft')$$, 'an unpublished work takes no enquiries');
SELECT is_empty($$SELECT * FROM enquiry_target('asha-archived')$$, 'an archived work takes no enquiries');
SELECT is_empty($$SELECT * FROM enquiry_target('chitra-work')$$, 'a suspended gallery takes no enquiries');
SELECT is_empty('SELECT 1 FROM enquiries UNION ALL SELECT 1 FROM contacts', 'outside a gallery, no enquiries or contacts are visible');

-- Inside gallery B.
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT results_eq('SELECT message FROM enquiries', ARRAY['Price?'], 'gallery B sees only its own enquiries');
SELECT is_empty('SELECT 1 FROM consents', 'gallery B sees none of gallery A''s consents');

SELECT * FROM finish();
ROLLBACK;
