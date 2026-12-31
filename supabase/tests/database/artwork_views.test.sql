-- Views of a work: counted per day for listed works, not for the gallery's own people, and seen by that gallery only.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(7);
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test'), ('00000000-0000-0000-0000-0000000000b1', 'visitor@b.test');
INSERT INTO tenants (id, name, slug, status) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'views-gallery-a', 'active'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'views-gallery-b', 'active');
INSERT INTO memberships (id, tenant_id, user_id, status) VALUES ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000000a1', 'active');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, city, state) VALUES ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'views-a', 'Views Rooms', 'Pune', 'published');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Views Artist');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, status, published_at) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'views-a-1', 'Dawn', 'available', now()),
    ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-2', 'views-a-2', 'Dusk', 'available', NULL);

SET LOCAL ROLE app;
SELECT lives_ok($$SELECT artwork_viewed('views-a-1')$$, 'a visitor without an account is counted');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000b1', true);
SELECT lives_ok($$SELECT artwork_viewed('views-a-1'), artwork_viewed('views-a-2'), artwork_viewed('no-such-work')$$, 'so is someone signed in');
SELECT set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
SELECT lives_ok($$SELECT artwork_viewed('views-a-1')$$, 'the owner may look');
SELECT is((SELECT count(*)::int FROM artwork_views), 0, 'nobody reads the counts outside the gallery');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is((SELECT count(*)::int FROM artwork_views), 0, 'or from another one');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true);
SELECT results_eq('SELECT artwork_id, views FROM artwork_views', $$VALUES ('00000000-0000-0000-0000-0000000007a1'::uuid, 2)$$, 'two views of the listed work: not the owner''s, not of the unlisted one');
SELECT throws_ok($$UPDATE artwork_views SET views = 1000$$, '42501', NULL, 'the gallery cannot change them');
RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
