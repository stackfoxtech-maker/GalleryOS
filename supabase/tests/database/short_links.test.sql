-- Short links, scans and role grants (bible §6.5, §20.8).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(14);

SELECT is((SELECT count(*)::int FROM role_permissions), 255, 'the §6.5 matrix is seeded, 11 grants for challans and 1 for bank details');
SELECT is((SELECT array_agg(r.code || ':' || rp.mode ORDER BY r.code) FROM role_permissions rp
           JOIN roles r ON r.id = rp.role_id WHERE rp.permission_key = 'inventory.link.write'),
          ARRAY['CUR:allow','DIR:allow','INT:draft','MGR:allow','MKT:allow','OWN:allow','REG:allow'],
          'link write follows the matrix');

SELECT is((SELECT array_agg(p.proname::text) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.prosecdef
             AND (has_function_privilege('anon', p.oid, 'EXECUTE')
                  OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
          NULL, 'no owner-run function is callable through the Data API');

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'asha@a.test');
INSERT INTO tenants (id, name, slug, status) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a', 'active'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b', 'suspended');
INSERT INTO short_links (code, tenant_id, target_type, target_id, channel, placement) VALUES
    ('AAAA2222', '00000000-0000-0000-0000-00000000000a', 'artwork', '00000000-0000-0000-0000-0000000005a0',
     'wall', 'label'),
    ('BBBB3333', '00000000-0000-0000-0000-00000000000b', 'artwork', '00000000-0000-0000-0000-0000000005b0',
     NULL, NULL);

SELECT throws_ok($$INSERT INTO short_links (code, tenant_id, target_type, target_id) VALUES
    ('ILOU0000', '00000000-0000-0000-0000-00000000000a', 'artwork', gen_random_uuid())$$,
    '23514', NULL, 'codes use Crockford base32 only');
SELECT throws_ok($$INSERT INTO short_links (code, tenant_id, target_type, target_id) VALUES
    ('CCCC4444', '00000000-0000-0000-0000-00000000000a', 'url', gen_random_uuid())$$,
    '23514', NULL, 'links point at records, not URLs');
SELECT throws_ok($$INSERT INTO short_links (code, tenant_id, target_type, target_id, channel, placement) VALUES
    ('CCCC4444', '00000000-0000-0000-0000-00000000000a', 'artwork', '00000000-0000-0000-0000-0000000005a0',
     'wall', 'label')$$,
    '23505', NULL, 'one link per target, channel and placement');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;

-- A visitor: no tenant set.
SELECT results_eq($$SELECT gallery_name, target_type, channel, placement FROM open_short_link('AAAA2222', 'qr', false)$$,
                  $$VALUES ('Gallery A', 'artwork', 'wall', 'label')$$, 'a visitor opens a link without a tenant, and the page knows where it was put');
SELECT is_empty($$SELECT * FROM open_short_link('ZZZZ9999', 'qr', false)$$, 'an unknown code opens nothing');
SELECT is_empty($$SELECT * FROM open_short_link('BBBB3333', 'qr', false)$$,
                'a suspended gallery''s links open nothing');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT results_eq('SELECT code, source FROM link_events', $$VALUES ('AAAA2222', 'qr')$$,
                  'the scan is recorded, and the unknown and suspended opens are not');
SELECT results_eq('SELECT code FROM short_links', ARRAY['AAAA2222'], 'tenant A sees only its own links');
SELECT throws_ok($$UPDATE short_links SET target_id = gen_random_uuid()$$, '42501', NULL,
                 'a printed code cannot be repointed');
SELECT throws_ok($$DELETE FROM link_events$$, '42501', NULL, 'scans cannot be deleted');
SELECT throws_ok($$INSERT INTO link_events (tenant_id, code, source) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'AAAA2222', 'qr')$$,
    '42501', NULL, 'scans are only recorded by opening a link');

SELECT * FROM finish();
ROLLBACK;
