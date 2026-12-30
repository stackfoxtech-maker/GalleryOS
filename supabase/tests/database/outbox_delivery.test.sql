-- Outbox delivery: each event is claimed once, comes back after a failure, and stops when sent or given up on.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(9);

INSERT INTO tenants (id, name, slug) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a');
INSERT INTO outbox (event_id, tenant_id, type, aggregate_id, data, occurred_at, attempts) VALUES
    ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', 'test.mail', gen_random_uuid(), '{}', now() - interval '2 minutes', 0),
    ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-00000000000a', 'test.mail', gen_random_uuid(), '{}', now() - interval '1 minute', 0),
    ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-00000000000a', 'test.other', gen_random_uuid(), '{}', now(), 0),
    ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-00000000000a', 'test.mail', gen_random_uuid(), '{}', now(), 10);

SELECT ok(NOT has_function_privilege('anon', 'claim_outbox(text[])', 'EXECUTE')
      AND NOT has_function_privilege('authenticated', 'finish_outbox(uuid, text)', 'EXECUTE'), 'browsers cannot touch delivery');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;

SELECT is((SELECT event_id FROM claim_outbox('{test.mail}')), '00000000-0000-0000-0000-0000000000f1'::uuid, 'the oldest event comes first');
SELECT is((SELECT event_id FROM claim_outbox('{test.mail}')), '00000000-0000-0000-0000-0000000000f2'::uuid, 'a claimed event is not handed out again');
SELECT is_empty($$SELECT * FROM claim_outbox('{test.mail}')$$, 'other types, claimed and given-up events stay put');
SELECT finish_outbox('00000000-0000-0000-0000-0000000000f1');
SELECT finish_outbox('00000000-0000-0000-0000-0000000000f2', 'mailbox on fire');

RESET ROLE;
SELECT ok((SELECT published_at IS NOT NULL AND last_error IS NULL FROM outbox WHERE event_id = '00000000-0000-0000-0000-0000000000f1'), 'a sent event is closed');
SELECT ok((SELECT published_at IS NULL AND last_error = 'mailbox on fire' AND next_attempt_at = now() + interval '1 minute'
             FROM outbox WHERE event_id = '00000000-0000-0000-0000-0000000000f2'), 'a failed event waits a minute');
UPDATE outbox SET next_attempt_at = now() WHERE type = 'test.mail';
SET LOCAL ROLE app;
SELECT results_eq($$SELECT event_id, attempts FROM claim_outbox('{test.mail}')$$,
    $$VALUES ('00000000-0000-0000-0000-0000000000f2'::uuid, 2)$$, 'then only the failed one is tried again');
RESET ROLE;
SELECT ok((SELECT next_attempt_at = now() + interval '2 minutes' FROM outbox WHERE event_id = '00000000-0000-0000-0000-0000000000f2'),
    'and the wait doubles');
SET LOCAL ROLE app;
SELECT is_empty('SELECT 1 FROM outbox', 'the API still cannot read events outside a gallery');

SELECT * FROM finish();
ROLLBACK;
