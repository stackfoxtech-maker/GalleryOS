-- Saved works and boards (S-ACC-02).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(22);

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000001a1', 'one@saves.test'), ('00000000-0000-0000-0000-0000000001a2', 'two@saves.test');
INSERT INTO tenants (id, name, slug, status) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'active');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, city, state) VALUES ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'test-a', 'Test A', 'Pune', 'published');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Artist A');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, published_at) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'test-a-1', 'One', 'available', now()),
    ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-2', 'test-a-2', 'Two', 'available', now());

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);

INSERT INTO boards (id, user_id, name) VALUES ('00000000-0000-0000-0000-0000000008a1', app_user(), 'Hall');
INSERT INTO saves (user_id, artwork_id, board_id, note, was_sold) VALUES (app_user(), '00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-0000000008a1', 'Private', false);
INSERT INTO saves (user_id, artwork_id, was_sold) VALUES (app_user(), '00000000-0000-0000-0000-0000000007a2', false);
SELECT is((SELECT count(*)::int FROM saves), 2, 'a person saves works');
SELECT is((SELECT heat FROM listed_works WHERE slug = 'test-a-1'), 1, 'which counts towards Trending');
SELECT throws_ok($$INSERT INTO saves (user_id, artwork_id, was_sold) VALUES ('00000000-0000-0000-0000-0000000001a2', '00000000-0000-0000-0000-0000000007a1', false)$$, '42501', NULL, 'nobody saves for someone else');
SELECT throws_ok($$UPDATE boards SET user_id = '00000000-0000-0000-0000-0000000001a2'$$, '42501', NULL, 'a board cannot be handed over');
SELECT throws_ok($$UPDATE boards SET share_token = repeat('a', 32)$$, '23514', NULL, 'a link always has an end');

SELECT is_empty($$SELECT 1 FROM shared_board(repeat('a', 32))$$, 'a board has no link by itself');
UPDATE boards SET share_token = repeat('a', 32), share_until = now() + interval '1 day';
SELECT is((SELECT works FROM shared_board(repeat('a', 32))), ARRAY['00000000-0000-0000-0000-0000000007a1']::uuid[], 'its owner makes one');

SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a2', true);
SELECT is_empty('SELECT 1 FROM saves UNION ALL SELECT 1 FROM boards', 'another person sees neither saves nor boards');
SELECT throws_ok($$INSERT INTO saves (user_id, artwork_id, board_id, was_sold) VALUES (app_user(), '00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-0000000008a1', false)$$, '23503', NULL, 'nor puts works on someone else''s board');
DELETE FROM boards; DELETE FROM saves;

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT is_empty('SELECT 1 FROM saves UNION ALL SELECT 1 FROM boards', 'nor does the gallery whose works they are');

SELECT set_config('app.tenant_id', '', true), set_config('app.user_id', '', true);
SELECT is_empty('SELECT 1 FROM saves UNION ALL SELECT 1 FROM boards', 'nor a visitor');
SELECT is((SELECT name FROM shared_board(repeat('a', 32))), 'Hall', 'but whoever has the link sees that board');
SELECT is_empty($$SELECT 1 FROM shared_board(NULL) UNION ALL SELECT 1 FROM shared_board('')$$, 'not without one');

SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000001a1', true);
SELECT is((SELECT count(*)::int FROM saves), 2, 'what others tried to delete is still there');
UPDATE boards SET share_until = now();
SELECT is_empty($$SELECT 1 FROM shared_board(repeat('a', 32))$$, 'a link stops at its end');
DELETE FROM boards;
SELECT is((SELECT count(*)::int FROM saves WHERE board_id IS NULL), 2, 'the works of a deleted board stay saved');
SELECT is((SELECT note FROM saves WHERE artwork_id = '00000000-0000-0000-0000-0000000007a1'), 'Private', 'with their notes');
SELECT throws_ok($$UPDATE saves SET was_sold = true$$, '42501', NULL, 'what it was when it was saved does not change');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
INSERT INTO posts (id, tenant_id, type, body) VALUES ('00000000-0000-0000-0000-0000000004a1', app_tenant(), 'installation_view', 'Hello');
UPDATE posts SET status = 'live', publish_at = now() WHERE id = '00000000-0000-0000-0000-0000000004a1';
SELECT set_config('app.tenant_id', '', true);
SELECT lives_ok($$INSERT INTO reactions (user_id, target_type, target_id, kind) VALUES (app_user(), 'post', '00000000-0000-0000-0000-0000000004a1', 'save')$$, 'a post is saved too');
SELECT results_eq($$SELECT save_count, likes FROM listed_posts WHERE id = '00000000-0000-0000-0000-0000000004a1'$$, 'VALUES (1, 0)', 'and that is no like');
SELECT throws_ok($$INSERT INTO reactions (user_id, target_type, target_id, kind) VALUES (app_user(), 'gallery', '00000000-0000-0000-0000-0000000000fa', 'save')$$, '23514', NULL, 'a gallery is followed, not saved');
SELECT is((SELECT count(*)::int FROM pg_class WHERE relname IN ('boards','saves') AND relrowsecurity AND relforcerowsecurity), 2, 'both tables keep people apart');
SELECT * FROM finish();
ROLLBACK;
