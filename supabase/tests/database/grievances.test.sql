-- Grievance tickets, their clocks, appeals and legal hold (S-PUB-23, S-ADM-05).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(23);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000001a1', 'one@grv.test'), ('00000000-0000-0000-0000-0000000001a2', 'two@grv.test');
INSERT INTO tenants (id, name, slug, status) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'active');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, city, state, published_at) VALUES ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'test-a', 'Test A', 'Pune', 'published', now());
GRANT USAGE ON SCHEMA extensions TO app, app_platform;
GRANT app, app_platform TO current_user WITH INHERIT FALSE, SET TRUE;
CREATE TEMP TABLE t (n text, number text, due_at timestamptz) ON COMMIT DROP;
GRANT ALL ON t TO app, app_platform;

SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '', true), set_config('app.user_id', '', true);
INSERT INTO t SELECT 'copyright', * FROM file_grievance('{"kind":"copyright","source":"web","name":"Asha","email":"Asha@grv.test","body":"Mine","url":"/g/test-a"}', 2160, 'gallery', 'test-a', 'copyright');
INSERT INTO t SELECT 'order', * FROM file_grievance('{"kind":"order","source":"web","name":"Court","email":"asha@grv.test","body":"Order 5"}', 180, NULL, NULL, NULL);
SELECT matches((SELECT number FROM t WHERE n = 'order'), '^GR-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$', 'a ticket has a number');
SELECT is((SELECT due_at FROM t WHERE n = 'order'), now() + interval '3 hours', 'and a deadline');
SELECT throws_ok('SELECT 1 FROM grievances', '42501', NULL, 'nobody outside the staff reads the tickets');
SELECT is((SELECT grievance_status(lower(number)) ? 'name' OR grievance_status(number) ? 'body' FROM t WHERE n = 'order'), false, 'the number opens the state, not who wrote what');
SELECT is((SELECT grievance_status(number)->>'status' FROM t WHERE n = 'order'), 'received', 'which is received');
SELECT is(grievance_status('GR-0000-0000-0000'), NULL, 'a wrong number opens nothing');
SELECT is((SELECT appeal_grievance(number, 'x') FROM t WHERE n = 'order'), false, 'there is no appeal before an answer');
SELECT file_grievance('{"kind":"other","source":"web","name":"A","email":"asha@grv.test","body":"x"}', 10080, NULL, NULL, NULL) FROM generate_series(1, 3);
SELECT throws_ok($$SELECT file_grievance('{"kind":"other","source":"web","name":"A","email":"ASHA@grv.test","body":"x"}', 10080, NULL, NULL, NULL)$$, '23514', 'too_many_grievances', 'five a day from one address');

RESET ROLE;
SELECT results_eq($$SELECT c.source, c.reason, c.severity, c.due_at FROM grievances g JOIN moderation_cases c ON c.id = g.case_id WHERE g.kind = 'copyright' AND g.email = 'Asha@grv.test'$$,
    $$VALUES ('grievance', 'copyright', 1, now() + interval '36 hours')$$, 'a takedown request opens a case about the page with its own deadline');
SELECT is((SELECT count(*)::int FROM outbox o JOIN grievances g ON g.id = o.aggregate_id WHERE g.email ILIKE 'asha@grv.test' AND o.type = 'grievance.received'), 5, 'every ticket is acknowledged by email');
SELECT is((SELECT count(*)::int FROM outbox o JOIN grievances g ON g.id = o.aggregate_id WHERE g.email ILIKE 'asha@grv.test' AND o.type = 'grievance.urgent'), 1, 'staff hear at once about an order');
UPDATE grievances SET due_at = now() + interval '40 minutes' WHERE kind = 'order' AND email = 'asha@grv.test';
SELECT tend_grievances();
SELECT tend_grievances();
SELECT is((SELECT count(*)::int FROM outbox o JOIN grievances g ON g.id = o.aggregate_id WHERE g.email ILIKE 'asha@grv.test' AND o.type = 'grievance.urgent'), 2, 'and once before its deadline');

SET LOCAL ROLE app_platform;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
SELECT throws_ok($$UPDATE grievances SET body = 'x'$$, '42501', NULL, 'staff cannot change what someone wrote');
SELECT throws_ok($$UPDATE grievances SET status = 'resolved' WHERE number = (SELECT number FROM t WHERE n = 'order')$$, '23514', NULL, 'no ticket closes without an outcome');
SELECT throws_ok($$UPDATE grievances SET status = 'resolved', outcome = 'acted', answer = 'Done', resolved_by = app_user() WHERE number = (SELECT number FROM t WHERE n = 'order')$$, '23514', NULL, 'nor without a time');
UPDATE grievances SET status = 'resolved', outcome = 'acted', answer = 'Done', resolved_by = app_user(), resolved_at = now() WHERE number IN (SELECT number FROM t);

SET LOCAL ROLE app;
SELECT is((SELECT (grievance_status(number)->>'may_appeal')::boolean FROM t WHERE n = 'order'), true, 'an answer can be appealed');
SELECT is((SELECT appeal_grievance(number, 'Not done') FROM t WHERE n = 'order'), true, 'by whoever has the number');
SELECT is((SELECT appeal_grievance(number, 'Again') FROM t WHERE n = 'order'), false, 'once');
SET LOCAL ROLE app_platform;
SELECT throws_ok($$UPDATE grievances SET status = 'resolved', review = 'upheld', reviewed_by = app_user() WHERE number = (SELECT number FROM t WHERE n = 'order')$$, '23514', NULL, 'the first person does not answer the appeal');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a2', true);
SELECT lives_ok($$UPDATE grievances SET status = 'resolved', review = 'upheld', review_note = 'Same', reviewed_by = app_user(), reviewed_at = now(), legal_hold = 'Case 7' WHERE number = (SELECT number FROM t WHERE n = 'order')$$, 'a second person does');

RESET ROLE;
UPDATE grievances SET resolved_at = now() - interval '4 years', reviewed_at = CASE WHEN reviewed_at IS NOT NULL THEN now() - interval '4 years' END WHERE number IN (SELECT number FROM t);
SELECT tend_grievances();
SELECT is((SELECT body || name FROM grievances WHERE number = (SELECT number FROM t WHERE n = 'copyright')), '', 'after 3 years the words and names are wiped');
SELECT is((SELECT answer FROM grievances WHERE number = (SELECT number FROM t WHERE n = 'copyright')), 'Done', 'but the register stays');
SELECT is((SELECT body FROM grievances WHERE number = (SELECT number FROM t WHERE n = 'order')), 'Order 5', 'and nothing on legal hold is touched');

SELECT * FROM finish();
ROLLBACK;
