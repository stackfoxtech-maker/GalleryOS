-- Offers: tenant walls, a closed offer and every step stay as they were, which ones the job is given, and erasure.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(14);
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Asha');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'a-one', 'One', 'available');
INSERT INTO contacts (id, tenant_id, full_name) VALUES
    ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera'),
    ('00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-00000000000b', 'Bina');
CREATE FUNCTION pg_temp.offer(n int, ends interval, made interval DEFAULT '3 days', contact text DEFAULT '8a1') RETURNS void LANGUAGE sql AS $$
    INSERT INTO offers (id, tenant_id, artwork_id, contact_id, owner_id, amount_minor, currency, from_gallery, expires_at, created_at) VALUES
        (('00000000-0000-0000-0000-000000000f0' || n)::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000007a1',
         ('00000000-0000-0000-0000-000000000' || contact)::uuid, '00000000-0000-0000-0000-0000000000a1', 5000, 'INR', false, now() + ends, now() - made) $$;

SELECT throws_ok($$SELECT pg_temp.offer(9, '1 day', '1 day', '8b1')$$, '23503', NULL, 'an offer cannot name another gallery''s contact');
SELECT pg_temp.offer(1, '5 days');                         -- not due
SELECT pg_temp.offer(2, '-1 minute');                      -- ran out
SELECT pg_temp.offer(3, '5 hours');                        -- needs a reminder
SELECT pg_temp.offer(4, '5 hours');                        -- had one
UPDATE offers SET expiring_notified_at = now() WHERE id = '00000000-0000-0000-0000-000000000f04';
SELECT pg_temp.offer(5, '5 hours', '1 minute');            -- was only ever short
SELECT is((SELECT array_agg(right(offer_id::text, 1) ORDER BY offer_id) FROM due_offers() WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'), ARRAY['2','3'], 'the job gets those that ran out or need a reminder');
SELECT throws_ok($$UPDATE offers SET status = 'accepted' WHERE id = '00000000-0000-0000-0000-000000000f01'$$, '23514', NULL, 'a closed offer says when');
SELECT throws_ok($$INSERT INTO offer_moves (id, tenant_id, offer_id, kind, from_gallery, amount_minor) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000f01', 'accept', true, 5000)$$, '23514', NULL, 'every step but running out has a person');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
SET LOCAL ROLE app;
INSERT INTO offer_moves (id, tenant_id, offer_id, kind, from_gallery, amount_minor, note, user_id) VALUES
    ('00000000-0000-0000-0000-00000000f101', app_tenant(), '00000000-0000-0000-0000-000000000f01', 'offer', false, 5000, 'By phone', app_user());
SELECT throws_ok($$UPDATE offer_moves SET amount_minor = 1$$, '42501', NULL, 'a step cannot be changed');
SELECT throws_ok($$DELETE FROM offers$$, '42501', NULL, 'an offer cannot be deleted');
SELECT lives_ok($$UPDATE offers SET status = 'accepted', closed_at = now() WHERE id = '00000000-0000-0000-0000-000000000f01'$$, 'an open offer can be agreed to');
SELECT throws_ok($$UPDATE offers SET amount_minor = 1 WHERE id = '00000000-0000-0000-0000-000000000f01'$$, '23000', NULL, 'the agreed amount stays');
SELECT throws_ok($$UPDATE offers SET status = 'open', closed_at = NULL WHERE id = '00000000-0000-0000-0000-000000000f01'$$, '23000', NULL, 'and it cannot be opened again');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is((SELECT count(*) FROM offers) + (SELECT count(*) FROM offer_moves), 0::bigint, 'another gallery sees none of it');
RESET ROLE;

SELECT wipe_contact(ARRAY['00000000-0000-0000-0000-0000000008a1'::uuid]);
SELECT is((SELECT count(*) FROM offers WHERE status = 'open' AND tenant_id = '00000000-0000-0000-0000-00000000000a'), 0::bigint, 'erasing a contact ends their open offers');
SELECT is((SELECT status FROM offers WHERE id = '00000000-0000-0000-0000-000000000f01'), 'accepted', 'an agreed one stays');
SELECT is((SELECT note FROM offer_moves WHERE id = '00000000-0000-0000-0000-00000000f101'), NULL, 'without its notes');
SELECT is((SELECT full_name FROM contacts WHERE id = '00000000-0000-0000-0000-0000000008a1'), 'Deleted contact', 'and the name is gone');
SELECT * FROM finish();
ROLLBACK;
