-- Secure NFC taps: counters only go up, retired and unknown tags fail, every tap is recorded (ADR 0003).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(13);

INSERT INTO tenants (id, name, slug, status) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a', 'active'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b', 'active');
INSERT INTO short_links (code, tenant_id, target_type, target_id) VALUES
    ('AAAA2222', '00000000-0000-0000-0000-00000000000a', 'artwork', '00000000-0000-0000-0000-0000000005a0'),
    ('BBBB3333', '00000000-0000-0000-0000-00000000000b', 'artwork', '00000000-0000-0000-0000-0000000005b0');
INSERT INTO nfc_tags (tenant_id, code, uid) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'AAAA2222', '04A1B2C3D4E5F6'),
    ('00000000-0000-0000-0000-00000000000b', 'BBBB3333', '04B1B2C3D4E5F6');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;

-- A visitor: no tenant set.
SELECT results_eq($$SELECT gallery_name, verdict FROM open_nfc_tap('AAAA2222', '04A1B2C3D4E5F6', 5, false)$$,
                  $$VALUES ('Gallery A', 'genuine')$$, 'a first tap is genuine');
SELECT results_eq($$SELECT verdict FROM open_nfc_tap('AAAA2222', '04A1B2C3D4E5F6', 5, false)$$,
                  ARRAY['replayed'], 'the same counter again is a replay');
SELECT results_eq($$SELECT verdict FROM open_nfc_tap('AAAA2222', '04A1B2C3D4E5F6', 4, false)$$,
                  ARRAY['replayed'], 'an older counter is a replay');
SELECT results_eq($$SELECT verdict FROM open_nfc_tap('AAAA2222', '04A1B2C3D4E5F6', 6, false)$$,
                  ARRAY['genuine'], 'the next tap is genuine');
SELECT results_eq($$SELECT verdict FROM open_nfc_tap('AAAA2222', '04FFFFFFFFFFFF', 1, false)$$,
                  ARRAY['unregistered'], 'a tag nobody registered fails');
SELECT results_eq($$SELECT verdict FROM open_nfc_tap('AAAA2222', '04B1B2C3D4E5F6', 1, false)$$,
                  ARRAY['unregistered'], 'a tag registered to another link fails');
SELECT results_eq($$SELECT verdict FROM open_nfc_tap('AAAA2222', NULL, NULL, false)$$,
                  ARRAY['invalid'], 'a tap whose MAC failed is recorded as invalid');
SELECT is_empty($$SELECT * FROM open_nfc_tap('ZZZZ9999', '04A1B2C3D4E5F6', 9, false)$$,
                'an unknown code opens nothing');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT results_eq($$SELECT verdict FROM link_events ORDER BY at, verdict$$,
                  ARRAY['genuine','genuine','invalid','replayed','replayed','unregistered','unregistered'],
                  'every tap is recorded with its verdict');
SELECT results_eq('SELECT uid, last_counter FROM nfc_tags', $$VALUES ('04A1B2C3D4E5F6', 6)$$,
                  'tenant A sees only its own tags, with the last counter');
SELECT throws_ok($$UPDATE nfc_tags SET last_counter = 0$$, '42501', NULL, 'staff cannot wind a counter back');

UPDATE nfc_tags SET status = 'retired', retired_at = now();
SELECT results_eq($$SELECT verdict FROM open_nfc_tap('AAAA2222', '04A1B2C3D4E5F6', 7, false)$$,
                  ARRAY['retired'], 'a retired tag fails');
SELECT throws_ok($$UPDATE nfc_tags SET status = 'active', retired_at = NULL$$, '23514', NULL,
                 'a retired tag stays retired');

SELECT * FROM finish();
ROLLBACK;
