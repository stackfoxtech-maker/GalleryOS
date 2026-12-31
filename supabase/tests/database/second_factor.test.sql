-- Who needs a second factor, what a half sign-in is worth, and what is written when one changes.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(17);
GRANT USAGE ON SCHEMA extensions TO app, app_platform;
GRANT app, app_platform TO current_user WITH INHERIT FALSE, SET TRUE;

INSERT INTO auth.users (id, email) VALUES
    ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test'), ('00000000-0000-0000-0000-0000000000a2', 'sales@a.test'), ('00000000-0000-0000-0000-0000000000b1', 'owner@b.test');
INSERT INTO tenants (id, name, slug) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO memberships (id, tenant_id, user_id, status) VALUES
    ('00000000-0000-0000-0000-00000000c0a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', 'active'),
    ('00000000-0000-0000-0000-00000000c0a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a2', 'active'),
    ('00000000-0000-0000-0000-00000000c0b1', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000b1', 'active');
INSERT INTO member_roles (tenant_id, membership_id, role_id)
SELECT m.tenant_id, m.id, r.id FROM memberships m JOIN roles r ON r.tenant_id IS NULL AND r.code = CASE WHEN m.id = '00000000-0000-0000-0000-00000000c0a2' THEN 'SAL' ELSE 'OWN' END
 WHERE m.id IN ('00000000-0000-0000-0000-00000000c0a1', '00000000-0000-0000-0000-00000000c0a2', '00000000-0000-0000-0000-00000000c0b1');
INSERT INTO auth.sessions (id, user_id, created_at, aal) VALUES ('00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-0000000000a1', now(), 'aal1');

SELECT is((SELECT array_agg(code ORDER BY code) FROM roles WHERE tenant_id IS NULL AND second_factor), '{CA,DIR,FIN,HR,OWN}', 'the roles of the bible need one');

CREATE FUNCTION pg_temp.be(person text) RETURNS void LANGUAGE sql AS $$
    SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000' || person, true) $$;
SELECT pg_temp.be('a2');
SET LOCAL ROLE app;
SELECT ok(EXISTS (SELECT 1 FROM acting_grants WHERE permission_key = 'crm.contact.read') AND NOT second_factor_due(), 'sales staff work without one');
SELECT pg_temp.be('a1');
SELECT is((SELECT count(*) FROM acting_grants), 0::bigint, 'an owner without one may do nothing');
SELECT ok(second_factor_due(), 'and is told why');
SELECT ok(session_live('00000000-0000-0000-0000-0000000005a1'), 'their emailed code is a sign-in, to set one up');
SELECT throws_ok($$SELECT reset_second_factor(app_user())$$, '42501', NULL, 'the gallery API cannot take factors away');
RESET ROLE;

INSERT INTO auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
VALUES ('00000000-0000-0000-0000-0000000006a1', '00000000-0000-0000-0000-0000000000a1', 'Phone', 'totp', 'unverified', now(), now(), 'X');
SET LOCAL ROLE app;
SELECT ok(second_factor_due(), 'one that was never confirmed does not count');
RESET ROLE;
UPDATE auth.mfa_factors SET status = 'verified' WHERE id = '00000000-0000-0000-0000-0000000006a1';
SELECT is((SELECT count(*) FROM audit_log WHERE action = 'session.factor_add' AND tenant_id = '00000000-0000-0000-0000-00000000000a'), 1::bigint, 'confirming it is in the gallery''s log');
SELECT is((SELECT count(*) FROM outbox WHERE type = 'account.factor_added' AND aggregate_id = '00000000-0000-0000-0000-0000000000a1' AND tenant_id IS NULL), 1::bigint, 'and goes to their email');

SET LOCAL ROLE app;
SELECT ok(EXISTS (SELECT 1 FROM acting_grants WHERE permission_key = 'crm.contact.read') AND NOT second_factor_due(), 'now the owner may work');
SELECT ok(NOT session_live('00000000-0000-0000-0000-0000000005a1'), 'but a session with only the emailed code is over');
RESET ROLE;
UPDATE auth.sessions SET aal = 'aal2' WHERE id = '00000000-0000-0000-0000-0000000005a1';
SET LOCAL ROLE app;
SELECT ok(session_live('00000000-0000-0000-0000-0000000005a1'), 'and one with both codes is not');
SELECT ok(has_second_factor('00000000-0000-0000-0000-0000000000a1'), 'people in one gallery see that of each other');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000b1', true);
SELECT ok(NOT has_second_factor('00000000-0000-0000-0000-0000000000a1'), 'another gallery does not');
RESET ROLE;

SET LOCAL ROLE app_platform;
SELECT ok(reset_second_factor('00000000-0000-0000-0000-0000000000a1') AND NOT reset_second_factor('00000000-0000-0000-0000-0000000000a1'), 'platform staff can take them away, once');
RESET ROLE;
SELECT is((SELECT count(*) FROM auth.sessions WHERE user_id = '00000000-0000-0000-0000-0000000000a1'), 0::bigint, 'which ends their sessions');
SELECT is((SELECT count(*) FROM outbox WHERE type = 'account.factor_removed' AND aggregate_id = '00000000-0000-0000-0000-0000000000a1'), 1::bigint, 'and is emailed to them');
SELECT * FROM finish();
ROLLBACK;
