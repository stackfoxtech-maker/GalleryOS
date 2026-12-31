-- Posts, system posts, follows and reactions (S-MKT-07, S-PUB-14, S-PUB-15).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(35);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000001a1', 'one@posts.test'), ('00000000-0000-0000-0000-0000000001a2', 'two@posts.test');
INSERT INTO tenants (id, name, slug, status) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'active'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'test-gallery-b', 'active');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, city, state) VALUES
    ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'test-a', 'Test A', 'Pune', 'published'),
    ('00000000-0000-0000-0000-0000000000fb', '00000000-0000-0000-0000-00000000000b', 'test-b', 'Test B', 'Delhi', 'published');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Artist A');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, price_visibility, retail_price_minor) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'test-a-1', 'One', 'available', 'on_request', 777),
    ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-2', 'test-a-2', 'Two', 'available', 'public', 500),
    ('00000000-0000-0000-0000-0000000007a3', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-3', 'test-a-3', 'Three', 'available', 'public', 500);
INSERT INTO exhibitions (id, tenant_id, slug, title, starts_on, ends_on, opening_at, venue_name, venue_address, venue_city) VALUES
    ('00000000-0000-0000-0000-0000000005a1', '00000000-0000-0000-0000-00000000000a', 'test-show-a1', 'Show', today_in('Asia/Kolkata'), today_in('Asia/Kolkata') + 5, now(), 'Hall', '9 Road', 'Goa'),
    ('00000000-0000-0000-0000-0000000005a2', '00000000-0000-0000-0000-00000000000a', 'test-show-a2', 'Old show', today_in('Asia/Kolkata') - 9, today_in('Asia/Kolkata') - 5, NULL, 'Hall', '9 Road', 'Goa');

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);

UPDATE artworks SET published_at = now() WHERE inventory_no IN ('A-1', 'A-2');
SELECT is((SELECT count(*)::int FROM posts WHERE type = 'new_works' AND status = 'live'), 1, 'works published on one day share a post');
SELECT is((SELECT count(*)::int FROM post_works), 2, 'with both works');
UPDATE artworks SET published_at = NULL WHERE inventory_no = 'A-1';
SELECT is((SELECT count(*)::int FROM listed_post_works WHERE tenant_id = app_tenant()), 1, 'a work taken off the site leaves the post');
UPDATE artworks SET published_at = now() WHERE inventory_no = 'A-1';
SELECT is((SELECT count(*)::int FROM post_works), 2, 'publishing it again does not announce it twice');
SELECT is((SELECT price_minor FROM listed_post_works WHERE slug = 'test-a-1'), NULL, 'a tagged work never carries a hidden price');
UPDATE exhibitions SET published_at = now();
SELECT results_eq('SELECT show_id FROM posts WHERE type = ''show_announcement''', $$VALUES ('00000000-0000-0000-0000-0000000005a1'::uuid)$$, 'a show is announced, but not one that has ended');
SELECT lives_ok('SELECT tend_feed()', 'the hourly job runs');
SELECT lives_ok('SELECT tend_feed()', 'and again');
SELECT is((SELECT count(*)::int FROM posts WHERE type = 'opening_tonight'), 1, 'an opening today is announced once');

SELECT throws_ok($$UPDATE posts SET likes = 99$$, '42501', NULL, 'a gallery cannot write its likes');
SELECT throws_ok($$UPDATE posts SET system_key = 'x'$$, '42501', NULL, 'nor make a post look like the platform''s');
SELECT throws_ok($$DELETE FROM posts$$, '42501', NULL, 'a post is removed, never deleted');
INSERT INTO posts (id, tenant_id, type, body) VALUES ('00000000-0000-0000-0000-0000000004a1', app_tenant(), 'installation_view', 'Hello');
SELECT is_empty($$SELECT 1 FROM listed_posts WHERE id = '00000000-0000-0000-0000-0000000004a1'$$, 'a draft is not public');
UPDATE posts SET status = 'live', publish_at = now() WHERE id = '00000000-0000-0000-0000-0000000004a1';
SELECT is((SELECT followers FROM listed_posts WHERE id = '00000000-0000-0000-0000-0000000004a1'), 0, 'a published one is');

-- As a visitor who is signed in, in no gallery.
SELECT set_config('app.tenant_id', '', true);
SELECT is_empty('SELECT 1 FROM posts', 'a visitor reads posts from the public list only');
INSERT INTO follows (follower_id, target_type, target_id) VALUES (app_user(), 'gallery', '00000000-0000-0000-0000-0000000000fa');
INSERT INTO reactions (user_id, target_type, target_id, kind) VALUES (app_user(), 'post', '00000000-0000-0000-0000-0000000004a1', 'like');
SELECT results_eq($$SELECT followers, likes FROM listed_posts WHERE id = '00000000-0000-0000-0000-0000000004a1'$$, 'VALUES (1, 1)', 'a follow and a like are counted');
SELECT throws_ok($$INSERT INTO reactions (user_id, target_type, target_id, kind) VALUES (app_user(), 'gallery', '00000000-0000-0000-0000-0000000000fa', 'like')$$, '23514', NULL, 'a gallery is followed, not liked');
SELECT throws_ok($$INSERT INTO follows (follower_id, target_type, target_id) VALUES ('00000000-0000-0000-0000-0000000001a2', 'gallery', '00000000-0000-0000-0000-0000000000fa')$$, '42501', NULL, 'nobody follows for someone else');
SELECT posts_shown(ARRAY['00000000-0000-0000-0000-0000000004a1']::uuid[]);
SELECT is((SELECT count(*)::int FROM post_seen), 0, 'nothing is remembered about someone who did not allow it');
SELECT set_feed_history(true, 'su-1.0', 'privacy_page');
SELECT posts_shown(ARRAY['00000000-0000-0000-0000-0000000004a1']::uuid[]);
SELECT posts_shown(ARRAY['00000000-0000-0000-0000-0000000004a1']::uuid[]);
SELECT is((SELECT impressions FROM listed_posts WHERE id = '00000000-0000-0000-0000-0000000004a1'), 1, 'a person counts as one view');
SELECT is((SELECT count(*)::int FROM post_seen), 1, 'which only they can see');
INSERT INTO feed_orders (id, user_id, post_ids) VALUES ('00000000-0000-0000-0000-0000000005a1', app_user(), '{}');
SELECT throws_ok($$INSERT INTO feed_orders (id, user_id, post_ids) VALUES ('00000000-0000-0000-0000-0000000005a2', '00000000-0000-0000-0000-0000000001a2', '{}')$$, '42501', NULL, 'nobody saves a feed order for someone else');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a2', true);
SELECT is_empty('SELECT 1 FROM feed_orders', 'a feed order is its reader''s own');
SELECT is_empty('SELECT 1 FROM post_seen UNION ALL SELECT 1 FROM follows UNION ALL SELECT 1 FROM reactions', 'another person sees none of it');
DELETE FROM reactions;
SELECT is((SELECT likes FROM listed_posts WHERE id = '00000000-0000-0000-0000-0000000004a1'), 1, 'nor can they take a like back');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
DELETE FROM reactions;
SELECT is((SELECT likes FROM listed_posts WHERE id = '00000000-0000-0000-0000-0000000004a1'), 0, 'its owner can');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is_empty('SELECT 1 FROM posts UNION ALL SELECT 1 FROM post_works', 'another gallery reads neither drafts nor tags');
SELECT throws_ok($$INSERT INTO post_works VALUES (app_tenant(), '00000000-0000-0000-0000-0000000004a1', '00000000-0000-0000-0000-0000000007a1', 1)$$, '23503', NULL, 'nor tags its works');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
UPDATE artworks SET published_at = NULL;
SELECT is_empty($$SELECT 1 FROM listed_posts WHERE type = 'new_works' AND tenant_id = app_tenant()$$, 'a system post whose works are gone is not listed');
UPDATE posts SET status = 'removed' WHERE type = 'new_works';
UPDATE artworks SET published_at = now() WHERE inventory_no = 'A-3';
SELECT is_empty($$SELECT 1 FROM listed_posts WHERE type = 'new_works' AND tenant_id = app_tenant()$$, 'a removed day stays removed');

-- FED-008: a gallery that has switched the automatic posts off.
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
UPDATE tenants SET auto_posts = false WHERE id = app_tenant();
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006b0', app_tenant(), 'Artist B');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, published_at) VALUES
    ('00000000-0000-0000-0000-0000000007b1', app_tenant(), '00000000-0000-0000-0000-0000000006b0', 'B-1', 'test-b-1', 'One', 'available', NULL),
    ('00000000-0000-0000-0000-0000000007b2', app_tenant(), '00000000-0000-0000-0000-0000000006b0', 'B-2', 'test-b-2', 'Two', 'available', NULL);
INSERT INTO exhibitions (id, tenant_id, slug, title, starts_on, ends_on, opening_at, venue_name, venue_address, venue_city)
VALUES ('00000000-0000-0000-0000-0000000005b1', app_tenant(), 'test-show-b1', 'Show B', today_in('Asia/Kolkata'), today_in('Asia/Kolkata') + 5, now(), 'Hall', '9 Road', 'Goa');
UPDATE artworks SET published_at = now() WHERE inventory_no = 'B-1';
UPDATE exhibitions SET published_at = now();
SELECT tend_feed();
SELECT is_empty('SELECT 1 FROM posts', 'nothing is posted by itself while the switch is off');
UPDATE tenants SET auto_posts = true WHERE id = app_tenant();
SELECT is_empty('SELECT 1 FROM posts', 'switching it on announces nothing from before');
UPDATE artworks SET published_at = now() WHERE inventory_no = 'B-2';
SELECT results_eq('SELECT artwork_id FROM post_works', $$VALUES ('00000000-0000-0000-0000-0000000007b2'::uuid)$$, 'the next work is announced');
SELECT tend_feed();
SELECT is((SELECT count(*)::int FROM posts WHERE type = 'opening_tonight'), 1, 'and so is an opening today');
RESET ROLE;
UPDATE tenants SET status = 'suspended' WHERE id = '00000000-0000-0000-0000-00000000000a';
SELECT is_empty($$SELECT 1 FROM listed_posts WHERE tenant_id = '00000000-0000-0000-0000-00000000000a'$$, 'a suspended gallery''s posts leave the feed');

SELECT * FROM finish();
ROLLBACK;
