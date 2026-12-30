-- S-SET-01 settings columns and S-SET-02 invitations: who can see and change them.
-- Runs with `supabase test db`; everything is rolled back.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(14);

-- Fixtures (as the migration owner) ----------------------------------------------------------
INSERT INTO auth.users (id, email) VALUES
    ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test'),
    ('00000000-0000-0000-0000-0000000000c1', 'Cara@C.test'),
    ('00000000-0000-0000-0000-0000000000d1', 'dev@d.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO roles (id, tenant_id, code, name, default_scope) VALUES
    ('00000000-0000-0000-0000-0000000003b0', '00000000-0000-0000-0000-00000000000b', 'BX', 'B only', 'all');
INSERT INTO invitations (id, tenant_id, email, role_id, invited_by, expires_at)
SELECT '00000000-0000-0000-0000-0000000005a0', '00000000-0000-0000-0000-00000000000a', 'cara@c.test', id,
       '00000000-0000-0000-0000-0000000000a1', now() + interval '7 days'
FROM roles WHERE tenant_id IS NULL AND code = 'SAL';
INSERT INTO invitations (id, tenant_id, email, role_id, invited_by, expires_at)
SELECT '00000000-0000-0000-0000-0000000005b0', '00000000-0000-0000-0000-00000000000b', 'dev@d.test', id,
       '00000000-0000-0000-0000-0000000000a1', now() + interval '7 days'
FROM roles WHERE tenant_id IS NULL AND code = 'REG';

-- Constraints --------------------------------------------------------------------------------
SELECT throws_ok($$UPDATE tenants SET pan = 'ABC' WHERE slug = 'gallery-a'$$, '23514', NULL, 'PAN must have the PAN shape');
SELECT throws_ok($$INSERT INTO locations (id, tenant_id, name, kind, gstin) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'x', 'gallery', '27AAPFU0939F1Z')$$,
    '23514', NULL, 'GSTIN must have the GSTIN shape');
SELECT throws_ok($$INSERT INTO invitations (id, tenant_id, email, role_id, invited_by, expires_at)
    SELECT gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'Upper@c.test', id,
           '00000000-0000-0000-0000-0000000000a1', now() FROM roles WHERE tenant_id IS NULL AND code = 'SAL'$$,
    '23514', NULL, 'invitation emails are stored lower case');
SELECT throws_ok($$INSERT INTO invitations (id, tenant_id, email, role_id, invited_by, expires_at)
    SELECT gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'cara@c.test', id,
           '00000000-0000-0000-0000-0000000000a1', now() FROM roles WHERE tenant_id IS NULL AND code = 'DIR'$$,
    '23505', NULL, 'one open invitation per email per gallery');
SELECT throws_ok($$INSERT INTO invitations (id, tenant_id, email, role_id, invited_by, expires_at) VALUES
    (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'eve@e.test', '00000000-0000-0000-0000-0000000003b0',
     '00000000-0000-0000-0000-0000000000a1', now())$$,
    '23514', 'foreign_role', 'an invitation cannot offer another gallery''s role');

-- Act as the API -----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;

-- The invitee, before joining any gallery: no tenant set.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', true);
SELECT results_eq('SELECT id FROM invitations', ARRAY['00000000-0000-0000-0000-0000000005a0'::uuid],
                  'the invitee sees only their own invitation, matched by email in any case');
SELECT results_eq('SELECT name FROM tenants', ARRAY['Gallery A'], 'the invitee sees the inviting gallery''s name');
SELECT is_empty('SELECT 1 FROM locations', 'the invitee sees nothing else of that gallery');
SELECT is_empty($$UPDATE invitations SET status = 'accepted' RETURNING id$$,
                'the invitee cannot change an invitation without the API naming the gallery');

-- Gallery B's staff see only B's invitations.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000d1', true);
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT results_eq($$SELECT id FROM invitations WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$,
                  ARRAY[]::uuid[], 'gallery B cannot see gallery A''s invitations');
SELECT is_empty($$UPDATE invitations SET status = 'revoked'
                  WHERE id = '00000000-0000-0000-0000-0000000005a0' RETURNING id$$,
                'gallery B cannot revoke gallery A''s invitations');

-- Once accepted, the invitation is no longer visible to the invitee.
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000c1', true);
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT lives_ok($$UPDATE invitations SET status = 'accepted', accepted_at = now()
                  WHERE id = '00000000-0000-0000-0000-0000000005a0'$$, 'inside its gallery the invitation can be accepted');
SELECT set_config('app.tenant_id', '', true);
SELECT is_empty('SELECT 1 FROM invitations', 'an accepted invitation drops out of the invitee''s list');
SELECT is_empty('SELECT 1 FROM tenants', 'and so does the gallery''s name');

SELECT * FROM finish();
ROLLBACK;
