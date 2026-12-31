-- Comments, reports, moderation limits and appeals (S-PUB-15, S-ADM-04).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(36);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000001a1', 'owner@mod.test'), ('00000000-0000-0000-0000-0000000001a2', 'reader@mod.test'), ('00000000-0000-0000-0000-0000000001a3', 'staff@mod.test');
INSERT INTO tenants (id, name, slug, status) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'active'), ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'test-gallery-b', 'active');
INSERT INTO memberships (id, tenant_id, user_id, status) VALUES ('00000000-0000-0000-0000-0000000002a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000001a1', 'active');
INSERT INTO member_roles (tenant_id, membership_id, role_id) SELECT '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000002a1', id FROM roles WHERE code = 'OWN' AND tenant_id IS NULL;
INSERT INTO gallery_profiles (id, tenant_id, slug, name, city, state, published_at) VALUES ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'test-a', 'Test A', 'Pune', 'published', now());
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Artist A');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, published_at) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'test-a-1', 'One', 'available', now()),
    ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-2', 'test-a-2', 'Two', 'available', NULL);
INSERT INTO posts (id, tenant_id, type, body, status, publish_at) VALUES ('00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-00000000000a', 'installation_view', 'Hello', 'live', now());

GRANT USAGE ON SCHEMA extensions TO app, app_platform;
GRANT app, app_platform TO current_user WITH INHERIT FALSE, SET TRUE;

-- Comments, as a reader in no gallery -------------------------------------------------------------------------
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000001a2', true);
INSERT INTO comments (id, post_id, author_id, author_name, body) VALUES ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000004a1', app_user(), 'Reader', 'Lovely');
SELECT throws_ok($$INSERT INTO comments (id, post_id, author_id, author_name, body) VALUES (gen_random_uuid(), '00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-0000000001a1', 'Owner', 'x')$$, '42501', NULL, 'nobody comments as someone else');
SELECT throws_ok($$DELETE FROM comments$$, '42501', NULL, 'comments are wiped, not deleted');
SELECT is((SELECT comment_count FROM listed_posts WHERE id = '00000000-0000-0000-0000-0000000004a1'), 1, 'a comment is counted');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
SELECT is_empty('SELECT 1 FROM comments', 'the table shows people their own comments only');
INSERT INTO comments (id, post_id, parent_id, author_id, author_name, body) VALUES ('00000000-0000-0000-0000-0000000008a2', '00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-0000000008a1', app_user(), 'Owner', 'Thank you');
SELECT results_eq($$SELECT author, from_gallery FROM listed_comments WHERE post_id = '00000000-0000-0000-0000-0000000004a1' ORDER BY id$$, $$VALUES ('Reader', false), ('Owner', true)$$, 'a comment by the gallery''s own people says so');
SELECT throws_ok($$SELECT hold_comment('00000000-0000-0000-0000-0000000008a1', 2, 60)$$, '42501', NULL, 'nobody holds someone else''s comment');

SELECT hold_comment('00000000-0000-0000-0000-0000000008a2', 2, 60);
SELECT is((SELECT held FROM listed_comments WHERE id = '00000000-0000-0000-0000-0000000008a2'), true, 'a held comment shows to its author');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a2', true);
SELECT is_empty($$SELECT 1 FROM listed_comments WHERE id = '00000000-0000-0000-0000-0000000008a2'$$, 'and to nobody else');
SELECT is((SELECT comment_count FROM listed_posts WHERE id = '00000000-0000-0000-0000-0000000004a1'), 1, 'nor in the count');

-- Reports -----------------------------------------------------------------------------------------------------
SELECT is(report_content('artwork', 'test-a-2', 'fake', NULL, 2, 10080), NULL, 'what is not public cannot be reported');
SELECT is(report_content('post', 'not-a-uuid', 'spam', NULL, 3, 10080), NULL, 'an address that means nothing is refused quietly');
SELECT ok(report_content('artwork', 'test-a-1', 'fake', 'Seen elsewhere', 2, 10080) IS NOT NULL, 'a work is reported by its address');
SELECT report_content('artwork', 'test-a-1', 'fake', 'Again', 2, 10080);
SELECT report_content('post', '00000000-0000-0000-0000-0000000004a1', 'spam', NULL, 3, 10080), report_content('gallery', 'test-a', 'scam', NULL, 2, 10080);
SELECT throws_ok('SELECT 1 FROM moderation_cases', '42501', NULL, 'cases are not for the public');
SELECT throws_ok('SELECT 1 FROM moderation_reports', '42501', NULL, 'nor who reported what');
SELECT throws_ok($$INSERT INTO content_limits (target_type, target_id, effect, title, case_id) VALUES ('gallery', '00000000-0000-0000-0000-0000000000fa', 'removed', 'x', gen_random_uuid())$$, '42501', NULL, 'only staff take things down');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
SELECT report_content('artwork', 'test-a-1', 'illegal', NULL, 1, 180);

RESET ROLE;
SELECT results_eq($$SELECT c.reason, c.severity, c.due_at, (SELECT count(*)::int FROM moderation_reports r WHERE r.case_id = c.id) FROM moderation_cases c WHERE target_type = 'artwork' AND tenant_id = '00000000-0000-0000-0000-00000000000a'$$,
    $$VALUES ('illegal', 1, now() + interval '3 hours', 2)$$, 'reports of one work join one case, the worst reason sets the deadline, and nobody counts twice');
SELECT is((SELECT count(*)::int FROM outbox o JOIN moderation_cases c ON c.id = o.aggregate_id WHERE o.type = 'moderation.urgent' AND c.tenant_id = '00000000-0000-0000-0000-00000000000a'), 1, 'staff hear once that a legal clock started');
UPDATE moderation_cases SET due_at = now() + interval '30 minutes' WHERE target_type = 'artwork' AND tenant_id = '00000000-0000-0000-0000-00000000000a';
SELECT tend_moderation();
SELECT tend_moderation();
SELECT is((SELECT count(*)::int FROM outbox o JOIN moderation_cases c ON c.id = o.aggregate_id WHERE o.type = 'moderation.urgent' AND c.tenant_id = '00000000-0000-0000-0000-00000000000a'), 2, 'and once more before it runs out');

-- Decisions, as staff -------------------------------------------------------------------------------------------
SET LOCAL ROLE app_platform;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a3', true);
SELECT throws_ok($$INSERT INTO moderation_reports (case_id, reporter_id, reason) SELECT id, app_user(), 'spam' FROM moderation_cases$$, '42501', NULL, 'staff do not write reports');
SELECT is((SELECT count(*)::int FROM case_reports((SELECT id FROM moderation_cases WHERE target_type = 'artwork' AND tenant_id = '00000000-0000-0000-0000-00000000000a'))), 2, 'staff see who reported');
INSERT INTO content_limits (target_type, target_id, tenant_id, effect, title, case_id)
SELECT target_type, target_id, tenant_id, CASE target_type WHEN 'post' THEN 'restricted' ELSE 'removed' END, 'T', id FROM moderation_cases WHERE target_type IN ('artwork','post') AND tenant_id = '00000000-0000-0000-0000-00000000000a';
UPDATE moderation_cases SET status = 'actioned', outcome = 'remove', note = 'Why', decided_by = app_user(), decided_at = now() WHERE target_type = 'artwork' AND tenant_id = '00000000-0000-0000-0000-00000000000a';
SELECT throws_ok($$UPDATE moderation_cases SET status = 'actioned' WHERE target_type = 'post' AND tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23514', NULL, 'nothing leaves the queue without a decision');
SELECT is_empty($$SELECT 1 FROM listed_works WHERE slug = 'test-a-1'$$, 'a work taken down leaves the lists');
SELECT is_empty($$SELECT 1 FROM listed_artists WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, 'and its artist, when it was the only one');
SELECT is((SELECT restricted FROM listed_posts WHERE id = '00000000-0000-0000-0000-0000000004a1'), true, 'a restricted post keeps its page');

SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
SELECT is(public_artwork('test-a-1'), NULL, 'its own page is gone too');
SELECT is_empty($$SELECT 1 FROM enquiry_target('test-a-1')$$, 'and nobody can ask about it');
UPDATE artworks SET published_at = now(), title = 'New name' WHERE slug = 'test-a-1';
SELECT is(public_artwork('test-a-1'), NULL, 'the gallery cannot undo that by publishing again');
SELECT throws_ok('DELETE FROM content_limits', '42501', NULL, 'nor by removing the limit');
SELECT is((SELECT count(*)::int FROM content_limits), 2, 'but it sees what is limited');

-- Appeals ----------------------------------------------------------------------------------------------------------
SELECT set_config('app.tenant_id', '', true);
RESET ROLE;
CREATE TEMP TABLE c ON COMMIT DROP AS SELECT id FROM moderation_cases WHERE target_type = 'artwork' AND tenant_id = '00000000-0000-0000-0000-00000000000a';
GRANT SELECT ON c TO app;
SET LOCAL ROLE app;
SELECT is((SELECT my_case(id)->>'note' FROM c), 'Why', 'whoever publishes for the gallery reads the reason');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a2', true);
SELECT is((SELECT my_case(id) FROM c), NULL, 'the person who reported it does not');
SELECT is((SELECT appeal_case(id, 'Me too') FROM c), NULL, 'nor can they appeal');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
SELECT is((SELECT appeal_case(id, 'It is genuine') FROM c), true, 'the gallery appeals');
SELECT is((SELECT appeal_case(id, 'Again') FROM c), false, 'once');
SET LOCAL ROLE app_platform;
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a3', true);
SELECT throws_ok($$UPDATE moderation_cases SET status = 'closed', review = 'upheld', reviewed_by = app_user() WHERE target_type = 'artwork' AND tenant_id = '00000000-0000-0000-0000-00000000000a'$$, '23514', NULL, 'the person who decided does not answer the appeal');
DELETE FROM content_limits WHERE tenant_id = '00000000-0000-0000-0000-00000000000a';
SELECT isnt_empty($$SELECT 1 FROM listed_works WHERE slug = 'test-a-1'$$, 'taking the limit away puts the work back');

SELECT * FROM finish();
ROLLBACK;
