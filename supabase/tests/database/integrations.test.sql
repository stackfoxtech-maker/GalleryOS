-- S-SET-04, S-SAL-04: one live connection at a time, secrets gone on disconnect, galleries apart, a repeated message stops.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(14);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
CREATE FUNCTION pg_temp.connect(n int, gallery text DEFAULT 'a') RETURNS void LANGUAGE sql AS $$
    INSERT INTO integrations (id, tenant_id, provider, key_id, secret_enc, webhook_secret_enc, connected_by)
    VALUES (('00000000-0000-0000-0000-0000000001' || lpad(n::text, 2, '0'))::uuid, ('00000000-0000-0000-0000-00000000000' || gallery)::uuid, 'razorpay', 'rzp_test_x', '\x01', '\x02', '00000000-0000-0000-0000-0000000000a1') $$;
CREATE FUNCTION pg_temp.item(ref text, gallery text DEFAULT 'a', conn int DEFAULT 1) RETURNS void LANGUAGE sql AS $$
    INSERT INTO provider_items (id, tenant_id, integration_id, provider_ref, type, amount_minor, day)
    VALUES (gen_random_uuid(), ('00000000-0000-0000-0000-00000000000' || gallery)::uuid, ('00000000-0000-0000-0000-0000000001' || lpad(conn::text, 2, '0'))::uuid, ref, 'payment', 100, current_date) $$;

SELECT lives_ok($$SELECT pg_temp.connect(1)$$, 'a gallery connects');
SELECT throws_ok($$SELECT pg_temp.connect(2)$$, '23505', NULL, 'once at a time');
SELECT lives_ok($$SELECT pg_temp.connect(3, 'b')$$, 'another gallery connects its own');
SELECT throws_ok($$UPDATE integrations SET disconnected_at = now() WHERE id = '00000000-0000-0000-0000-000000000101'$$, '23514', NULL, 'disconnecting has to erase the secrets');
SELECT lives_ok($$INSERT INTO integration_log (id, tenant_id, integration_id, event_id, ok, what) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000101', 'evt_1', true, 'x')$$, 'a message is noted');
SELECT throws_ok($$INSERT INTO integration_log (id, tenant_id, integration_id, event_id, ok, what) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000101', 'evt_1', true, 'x')$$, '23505', NULL, 'once');
SELECT lives_ok($$SELECT pg_temp.item('pay_1')$$, 'a settled line is kept');
SELECT throws_ok($$SELECT pg_temp.item('pay_1')$$, '23505', NULL, 'once');
SELECT lives_ok($$SELECT pg_temp.item('pay_1', 'b', 3)$$, 'one gallery''s lines never block another''s');
SELECT throws_ok($$SELECT pg_temp.item('pay_2', 'b', 1)$$, '23503', NULL, 'or hang on its connection');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT is((SELECT count(*)::int FROM integrations), 1, 'the API sees only its gallery''s connection');
SELECT throws_ok($$UPDATE provider_items SET amount_minor = 1$$, '42501', NULL, 'and cannot change what the provider reported');
SELECT set_config('app.tenant_id', '', true);
SELECT is((SELECT tenant_id FROM webhook_connection('00000000-0000-0000-0000-000000000103')), '00000000-0000-0000-0000-00000000000b'::uuid, 'a message finds its gallery');
RESET ROLE;
UPDATE integrations SET disconnected_at = now(), secret_enc = NULL, webhook_secret_enc = NULL WHERE id = '00000000-0000-0000-0000-000000000103';
SELECT is((SELECT count(*)::int FROM webhook_connection('00000000-0000-0000-0000-000000000103')), 0, 'but not after disconnecting');
SELECT * FROM finish();
ROLLBACK;
