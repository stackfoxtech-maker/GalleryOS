-- Unclaimed listings, claims, transfers and their reversal (bible §9.3, §11.2; S-PUB-20, S-ADM-03).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(27);

INSERT INTO tenants (id, name, slug, status) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'active'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'test-gallery-b', 'active');
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'a1@test.example'), ('00000000-0000-0000-0000-0000000000b1', 'b1@test.example');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, city, state, about, places, website) VALUES
    ('00000000-0000-0000-0000-0000000000f1', NULL, 'test-free', 'Listed Name', 'Jaipur', 'unclaimed', NULL, '[{"id":"p","address":"1 Lane","city":"Jaipur"}]', 'https://listed.example'),
    ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'test-a', 'Own Draft A', NULL, 'draft', 'Our story', '[{"id":"q","address":null}]', NULL),
    ('00000000-0000-0000-0000-0000000000fb', '00000000-0000-0000-0000-00000000000b', 'test-b', 'Public B', 'Pune', 'published', NULL, '[]', NULL);

GRANT USAGE ON SCHEMA extensions TO app, app_platform;
GRANT app, app_platform TO current_user WITH INHERIT FALSE, SET TRUE;

-- Gallery A claims.
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
SELECT results_eq($$SELECT name, address, state, disputed FROM claim_target('test-free')$$, $$VALUES ('Listed Name'::text, '1 Lane'::text, 'free'::text, false)$$, 'a listing nobody has can be claimed');
SELECT is((SELECT state FROM claim_target('test-b')), 'taken', 'a gallery''s own page cannot');
SELECT is_empty($$SELECT 1 FROM claim_target('test-nothing')$$, 'nor one that does not exist');
SELECT lives_ok($$INSERT INTO listing_claims (id, tenant_id, profile_id, claimant_id) VALUES ('00000000-0000-0000-0000-0000000000ca', app_tenant(), '00000000-0000-0000-0000-0000000000f1', app_user())$$, 'a gallery starts a claim');
SELECT throws_ok($$INSERT INTO listing_claims (id, tenant_id, profile_id, claimant_id) VALUES (gen_random_uuid(), app_tenant(), '00000000-0000-0000-0000-0000000000f1', app_user())$$, '23505', NULL, 'one open claim on a listing for each gallery');
SELECT throws_ok($$INSERT INTO listing_claims (id, tenant_id, profile_id, claimant_id) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-0000000000f1', app_user())$$, '42501', NULL, 'and never in another gallery''s name');
SELECT throws_ok($$UPDATE listing_claims SET status = 'approved'$$, '23514', 'platform_only_state', 'a gallery cannot approve its claim');
SELECT lives_ok($$UPDATE listing_claims SET status = 'waiting', submitted_at = now()$$, 'it sends it');
SELECT throws_ok($$SELECT take_over_listing('00000000-0000-0000-0000-0000000000ca', '30 days')$$, '42501', NULL, 'and cannot take the listing');
SELECT is_empty($$UPDATE gallery_profiles SET name = 'Mine now' WHERE slug = 'test-free' RETURNING 1$$, 'or edit it while the claim is open');

-- Gallery B claims the same one.
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000b1', true);
SELECT is_empty('SELECT 1 FROM listing_claims', 'a gallery does not see another''s claim');
INSERT INTO listing_claims (id, tenant_id, profile_id, claimant_id) VALUES ('00000000-0000-0000-0000-0000000000cb', app_tenant(), '00000000-0000-0000-0000-0000000000f1', app_user());
UPDATE listing_claims SET status = 'waiting', submitted_at = now();
SELECT ok((SELECT disputed FROM claim_target('test-free')), 'two claims are a dispute');
SELECT ok(request_removal('test-free', NULL, 'Please'), 'anyone may ask for the removal of an unclaimed listing');
SELECT ok(NOT request_removal('test-b', NULL, 'Please'), 'but not of a gallery''s own page');
SELECT is((SELECT count(*)::int FROM generate_series(1, 9) WHERE request_removal('test-free', NULL, NULL)), 9, 'asking again is always answered');
SELECT throws_ok('SELECT 1 FROM removal_requests', '42501', NULL, 'a gallery cannot read who asked');

-- Staff.
RESET ROLE;
SET LOCAL ROLE app_platform;
SELECT is((SELECT count(*)::int FROM removal_requests WHERE profile_id = '00000000-0000-0000-0000-0000000000f1'), 5, 'and only a few requests are kept');
SELECT throws_ok($$SELECT take_over_listing('00000000-0000-0000-0000-0000000000cb', '30 days')$$, '23514', 'has_own_page', 'a gallery with a public page does not get a second one');
SELECT lives_ok($$SELECT take_over_listing('00000000-0000-0000-0000-0000000000ca', '30 days')$$, 'a claim is approved');
SELECT results_eq($$SELECT slug, name, state, verification_level, about, places->0->>'address', website FROM gallery_profiles WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$,
    $$VALUES ('test-free'::text, 'Listed Name'::text, 'draft'::text, 1, 'Our story'::text, '1 Lane'::text, 'https://listed.example'::text)$$, 'the gallery gets the listing, with its own text and the listed facts');
SELECT throws_ok($$SELECT take_over_listing('00000000-0000-0000-0000-0000000000cb', '30 days')$$, '23514', 'listing_not_free', 'nobody else gets it after that');
SET LOCAL ROLE app;
SELECT is((SELECT state FROM claim_target('test-free')), 'contest', 'others may still contest it in the appeal window');
RESET ROLE;
SET LOCAL ROLE app_platform;
SELECT lives_ok($$SELECT give_back_listing('00000000-0000-0000-0000-0000000000ca')$$, 'the transfer is reversed');
SELECT results_eq($$SELECT slug, name, state, about FROM gallery_profiles WHERE slug IN ('test-free','test-a') ORDER BY slug$$,
    $$VALUES ('test-a'::text, 'Own Draft A'::text, 'draft'::text, 'Our story'::text), ('test-free', 'Listed Name', 'unclaimed', NULL)$$, 'both pages are as they were');
SELECT throws_ok($$SELECT give_back_listing('00000000-0000-0000-0000-0000000000ca')$$, '23514', 'not_reversible', 'once only');
UPDATE gallery_profiles SET removed_at = now() WHERE slug = 'test-free';
SELECT is_empty($$SELECT 1 FROM listed_galleries WHERE slug = 'test-free'$$, 'a removed listing leaves the network');
SELECT throws_ok($$DELETE FROM listing_notes$$, '42501', NULL, 'the contact log cannot be deleted');

SELECT * FROM finish();
ROLLBACK;
