-- Approvals: no self-approval, one answer, a request that cannot be changed.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(9);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'one@a.test'), ('00000000-0000-0000-0000-0000000000a2', 'two@a.test');
INSERT INTO tenants (id, name, slug) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
CREATE FUNCTION pg_temp.ask(n int) RETURNS void LANGUAGE sql AS $$
    INSERT INTO approvals (id, tenant_id, action, entity, entity_id, requested_by, summary)
    VALUES (('00000000-0000-0000-0000-0000000000b' || n)::uuid, '00000000-0000-0000-0000-00000000000a', 'refund', 'payment', '00000000-0000-0000-0000-0000000000f1',
            '00000000-0000-0000-0000-0000000000a1', 'x') $$;
SELECT pg_temp.ask(1);
SELECT throws_ok($$SELECT pg_temp.ask(2)$$, '23505', NULL, 'one open request about the same thing');
SELECT throws_ok($$UPDATE approvals SET status = 'approved', decided_by = requested_by WHERE id = '00000000-0000-0000-0000-0000000000b1'$$, '23514', NULL, 'nobody approves their own request');
SELECT throws_ok($$UPDATE approvals SET payload = '{"amount_minor": 1}' WHERE id = '00000000-0000-0000-0000-0000000000b1'$$, '23514', 'approval_request_is_fixed', 'the request cannot be changed');
SELECT throws_ok($$UPDATE approvals SET status = 'approved' WHERE id = '00000000-0000-0000-0000-0000000000b1'$$, '23514', NULL, 'an answer names who gave it');
SELECT lives_ok($$UPDATE approvals SET status = 'approved', decided_by = '00000000-0000-0000-0000-0000000000a2' WHERE id = '00000000-0000-0000-0000-0000000000b1'$$, 'someone else approves');
SELECT throws_ok($$UPDATE approvals SET status = 'rejected' WHERE id = '00000000-0000-0000-0000-0000000000b1'$$, NULL, NULL, 'the answer is final');
SELECT lives_ok($$SELECT pg_temp.ask(3)$$, 'it can be asked again');
SELECT lives_ok($$UPDATE approvals SET status = 'approved', decided_by = requested_by, single_approver = true WHERE id = '00000000-0000-0000-0000-0000000000b3'$$, 'a gallery''s only approver is recorded as such');
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is_empty('SELECT 1 FROM approvals', 'another gallery sees none');
SELECT * FROM finish();
ROLLBACK;
