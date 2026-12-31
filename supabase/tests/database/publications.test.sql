-- S-CAT-04: a document belongs to one gallery, never changes, and opens for its reader only while its link lives.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(17);
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;

INSERT INTO auth.users (id, email) VALUES ('0a200000-0000-7000-8000-000000000001', 'pub-owner@x.test'), ('0a200000-0000-7000-8000-000000000002', 'pub-meera@x.test');
INSERT INTO tenants (id, name, slug, status) VALUES
    ('0a200000-0000-7000-8000-0000000000a1', 'Pub One', 'pub-one', 'active'),
    ('0a200000-0000-7000-8000-0000000000a2', 'Pub Two', 'pub-two', 'active');
INSERT INTO contacts (id, tenant_id, full_name, email, user_id) VALUES
    ('0a200000-0000-7000-8000-0000000000c1', '0a200000-0000-7000-8000-0000000000a1', 'Meera', 'pub-meera@x.test', '0a200000-0000-7000-8000-000000000002'),
    ('0a200000-0000-7000-8000-0000000000c2', '0a200000-0000-7000-8000-0000000000a2', 'Other', 'other@x.test', NULL);

SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '0a200000-0000-7000-8000-0000000000a1', true), set_config('app.user_id', '0a200000-0000-7000-8000-000000000001', true);

PREPARE add_doc(uuid, uuid, text, timestamptz) AS
    INSERT INTO publications (id, tenant_id, kind, title, contact_id, document, document_sha256, created_by, sent_to, link_until)
    VALUES ($1, app_tenant(), 'price_list', 'List', $2, '{"gallery":{"name":"Pub One"}}', '\x00', app_user(), $3, $4);
SELECT lives_ok($$EXECUTE add_doc('0a200000-0000-7000-8000-0000000000d1', '0a200000-0000-7000-8000-0000000000c1', 'pub-meera@x.test', now() + interval '30 days')$$, 'a document with a link');
SELECT lives_ok($$EXECUTE add_doc('0a200000-0000-7000-8000-0000000000d2', NULL, NULL, NULL)$$, 'a document for nobody in particular');
SELECT lives_ok($$EXECUTE add_doc('0a200000-0000-7000-8000-0000000000d3', '0a200000-0000-7000-8000-0000000000c1', 'pub-meera@x.test', now() - interval '1 second')$$, 'a document whose link has ended');
SELECT throws_ok($$EXECUTE add_doc('0a200000-0000-7000-8000-0000000000d4', NULL, 'x@x.test', now())$$, '23514', NULL, 'a link needs a known reader');
SELECT throws_ok($$EXECUTE add_doc('0a200000-0000-7000-8000-0000000000d4', '0a200000-0000-7000-8000-0000000000c1', 'x@x.test', NULL)$$, '23514', NULL, 'a link needs an end');
SELECT throws_ok($$EXECUTE add_doc('0a200000-0000-7000-8000-0000000000d4', '0a200000-0000-7000-8000-0000000000c2', NULL, NULL)$$, '23503', NULL, 'not for another gallery''s contact');
SELECT throws_ok($$UPDATE publications SET document = 'x'$$, '42501', NULL, 'the document never changes');
SELECT throws_ok($$UPDATE publications SET link_until = now() + interval '1 year'$$, '42501', NULL, 'nor how long the link lives');
SELECT throws_ok($$DELETE FROM publications$$, '42501', NULL, 'nor is it deleted by the gallery');
SELECT throws_ok($$UPDATE publications SET withdrawn_at = now() WHERE sent_to IS NULL$$, '23514', NULL, 'only a link can be withdrawn');

SELECT is((SELECT open FROM shared_publication('0a200000-0000-7000-8000-0000000000d1')), true, 'the link opens it');
SELECT is_empty($$SELECT * FROM shared_publication('0a200000-0000-7000-8000-0000000000d2')$$, 'one without a link cannot be opened');
SELECT is((SELECT open FROM shared_publication('0a200000-0000-7000-8000-0000000000d3')), false, 'nor one whose time is over');
UPDATE publications SET withdrawn_at = now() WHERE id = '0a200000-0000-7000-8000-0000000000d1';
SELECT is((SELECT open FROM shared_publication('0a200000-0000-7000-8000-0000000000d1')), false, 'nor one taken back');

SELECT set_config('app.tenant_id', '0a200000-0000-7000-8000-0000000000a2', true);
SELECT is_empty('SELECT * FROM publications', 'another gallery sees none');

SELECT set_config('app.tenant_id', '', true), set_config('app.user_id', '0a200000-0000-7000-8000-000000000002', true);
SELECT is(jsonb_array_length(my_documents()), 2, 'the reader finds what was sent to them in the copy of their data');

RESET ROLE;
SELECT wipe_contact(ARRAY['0a200000-0000-7000-8000-0000000000c1'::uuid]);
SELECT is((SELECT count(*)::int FROM publications WHERE tenant_id = '0a200000-0000-7000-8000-0000000000a1'), 1, 'and they go when the person takes their details back');
SELECT * FROM finish();
ROLLBACK;
