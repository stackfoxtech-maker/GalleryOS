-- Platform staff: what the role app_platform can and cannot see, and who may move a verification (S-ADM-01, S-ADM-02).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(24);

INSERT INTO auth.users (id, email) VALUES
    ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test'), ('00000000-0000-0000-0000-0000000000e1', 'ver@platform.test'), ('00000000-0000-0000-0000-0000000000e2', 'psa@platform.test');
INSERT INTO platform_staff (user_id, role) VALUES ('00000000-0000-0000-0000-0000000000e1', 'VER'), ('00000000-0000-0000-0000-0000000000e2', 'PSA');
INSERT INTO tenants (id, name, slug, legal_name, pan) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'A Pvt Ltd', 'AAAPA1234A'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'test-gallery-b', 'B Pvt Ltd', 'AAAPA1234A');
INSERT INTO locations (id, tenant_id, name, kind, gstin) VALUES ('00000000-0000-0000-0000-0000000001a0', '00000000-0000-0000-0000-00000000000a', 'Main', 'gallery', '27AAAPA1234A1Z5');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, state, verification_level) VALUES
    ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'test-a', 'Public A', 'published', 2);
INSERT INTO contacts (id, tenant_id, full_name) VALUES ('00000000-0000-0000-0000-0000000004a0', '00000000-0000-0000-0000-00000000000a', 'Secret Collector');
INSERT INTO verification_requests (id, tenant_id, level) VALUES ('00000000-0000-0000-0000-0000000008a0', '00000000-0000-0000-0000-00000000000a', 3);
INSERT INTO verification_documents (id, tenant_id, request_id, kind, file_name, mime, sha256, data_enc, uploaded_by) VALUES
    ('00000000-0000-0000-0000-0000000009a0', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a0', 'bank', 'cheque.pdf', 'application/pdf', '\x00', '\x01', '00000000-0000-0000-0000-0000000000a1');

GRANT USAGE ON SCHEMA extensions TO app, app_platform;
GRANT app, app_platform TO current_user WITH INHERIT FALSE, SET TRUE;

-- Staff, in no gallery
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000e1', true);
SET LOCAL ROLE app_platform;
SELECT is_empty($$SELECT 1 FROM contacts$$, 'staff see no contacts');
SELECT is_empty($$SELECT 1 FROM artworks UNION ALL SELECT 1 FROM invoices UNION ALL SELECT 1 FROM payments$$, 'nor works, invoices or payments');
SELECT is((SELECT count(*)::int FROM platform_staff WHERE user_id::text LIKE '%0000000000e_'), 2, 'staff see who is staff');
SELECT is((SELECT setup FROM platform_galleries('00000000-0000-0000-0000-00000000000a')), ARRAY['first work','first invoice'], 'the health view says what is left to set up');
SELECT is((platform_business('00000000-0000-0000-0000-00000000000a'))->'signals'->0->>'signal', 'same PAN', 'another gallery with the same PAN is a signal');
SELECT throws_ok($$DELETE FROM verification_documents$$, '42501', NULL, 'staff cannot delete documents');
SELECT throws_ok($$UPDATE verification_requests SET status = 'approved', first_approver = app_user(), reviewer_id = app_user() WHERE level = 3$$, '23514', NULL, 'one person cannot give both approvals of the highest level');
SELECT throws_ok($$UPDATE verification_requests SET status = 'approved', reviewer_id = app_user() WHERE level = 3$$, '23514', NULL, 'nor skip the first');
SELECT lives_ok($$INSERT INTO verification_decisions (id, tenant_id, subject, outcome, reviewer_id, checks, evidence, rule_version)
    VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'listing', 'approved', app_user(), '{}', '{}', 'test')$$, 'a decision is stored');
SELECT throws_ok($$INSERT INTO audit_log (id, tenant_id, actor_id, action, entity, entity_id) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', app_user(), 'x', 'x', gen_random_uuid())$$,
    '42501', NULL, 'staff cannot write in a gallery''s own log');
RESET ROLE;
SELECT throws_ok($$UPDATE verification_decisions SET outcome = 'rejected'$$, '23514', NULL, 'and never changes');

-- The gallery
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
SET LOCAL ROLE app;
SELECT is((SELECT file_name FROM verification_documents), 'cheque.pdf', 'the gallery sees which documents it sent');
SELECT throws_ok($$SELECT data_enc FROM verification_documents$$, '42501', NULL, 'but cannot read a file back');
SELECT throws_ok($$SELECT 1 FROM verification_decisions$$, '42501', NULL, 'nor the staff''s decisions');
SELECT throws_ok($$SELECT 1 FROM platform_staff$$, '42501', NULL, 'nor who is staff');
SELECT throws_ok($$UPDATE verification_requests SET status = 'approved'$$, '23514', NULL, 'and cannot approve itself');
SELECT lives_ok($$UPDATE verification_requests SET status = 'waiting', submitted_at = now()$$, 'it can send its request');
SELECT throws_ok($$UPDATE verification_requests SET status = 'draft'$$, '23514', 'platform_only_state', 'and not take it back');
SELECT throws_ok($$SELECT platform_business('00000000-0000-0000-0000-00000000000b')$$, '42501', NULL, 'a gallery cannot call the staff functions');
SELECT is(tenant_locked('00000000-0000-0000-0000-00000000000a'), false, 'an active gallery is not locked');

-- The badge
UPDATE locations SET name = 'Main hall';
SELECT is((SELECT verification_level FROM gallery_profiles), 2, 'a new location name keeps the badge');
UPDATE locations SET gstin = '27BBBPB1234B1Z5';
SELECT is((SELECT verification_level FROM gallery_profiles), 1, 'another GSTIN takes it off');
RESET ROLE;
UPDATE tenants SET status = 'suspended' WHERE id = '00000000-0000-0000-0000-00000000000a';
SELECT is(tenant_locked('00000000-0000-0000-0000-00000000000a'), true, 'a suspended gallery is');

UPDATE verification_documents SET delete_after = current_date - 1 WHERE tenant_id = '00000000-0000-0000-0000-00000000000a';
SELECT tidy_verification();
SELECT is((SELECT data_enc FROM verification_documents WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'), NULL, 'a document past its retention date is wiped');

SELECT * FROM finish();
ROLLBACK;
