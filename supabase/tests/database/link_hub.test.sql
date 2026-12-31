-- S-LNK-01, §20.11: a private link never gets out, a permission taken back works at once, dead links hide after three failures.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(29);
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
INSERT INTO auth.users (id, email) VALUES ('0a240000-0000-7000-8000-000000000001', 'link-one@x.test');
INSERT INTO tenants (id, name, slug, status) VALUES ('0a240000-0000-7000-8000-0000000000a1', 'Link One', 'link-one', 'active'), ('0a240000-0000-7000-8000-0000000000a2', 'Link Two', 'link-two', 'active');
INSERT INTO artists (id, tenant_id, name) VALUES ('0a240000-0000-7000-8000-0000000000b1', '0a240000-0000-7000-8000-0000000000a1', 'Asha');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, category, status, published_at) VALUES
    ('0a240000-0000-7000-8000-0000000000d1', '0a240000-0000-7000-8000-0000000000a1', '0a240000-0000-7000-8000-0000000000b1', 'L1', 'link-hub-test-one', 'One', 'painting', 'available', now());
INSERT INTO media (id, tenant_id, subject_type, subject_id, kind, storage_key, sha256, sort_order) VALUES
    ('0a240000-0000-7000-8000-0000000000e1', '0a240000-0000-7000-8000-0000000000a1', 'artwork', '0a240000-0000-7000-8000-0000000000d1', 'image', 'k/main', '\x01', 0),
    ('0a240000-0000-7000-8000-0000000000e2', '0a240000-0000-7000-8000-0000000000a1', 'artwork', '0a240000-0000-7000-8000-0000000000d1', 'image', 'k/cover', '\x02', 1);
INSERT INTO short_links (code, tenant_id, target_type, target_id) VALUES ('TESTAB12', '0a240000-0000-7000-8000-0000000000a1', 'artwork', '0a240000-0000-7000-8000-0000000000d1');

SELECT set_config('app.tenant_id', '0a240000-0000-7000-8000-0000000000a1', true), set_config('app.user_id', '0a240000-0000-7000-8000-000000000001', true);
SET LOCAL ROLE app;
PREPARE link(text, text, text, text, text) AS INSERT INTO media_links (id, tenant_id, subject_type, subject_id, provider, url, provider_ref, role, title, visibility, rights_basis)
    VALUES (('0a240000-0000-7000-8000-0000000001' || $1)::uuid, app_tenant(), 'artwork', '0a240000-0000-7000-8000-0000000000d1', $2, CASE WHEN $2 NOT LIKE 'own%' THEN 'https://x.test/' || $1 END, CASE WHEN $2 LIKE 'own%' THEN 'k/' || $1 END, $3, $1, $4, $5);
EXECUTE link('01', 'web', 'press', 'public', 'third_party_link');
EXECUTE link('02', 'youtube', 'talk', 'public', 'own');
EXECUTE link('03', 'own_audio', 'voice', 'story', 'artist_permitted');
EXECUTE link('04', 'own_video', 'process', 'public', 'own');
EXECUTE link('05', 'web', 'market_record', 'private', 'own');
EXECUTE link('06', 'web', 'internal', 'private', 'own');
SELECT throws_ok($$EXECUTE link('07', 'web', 'internal', 'story', 'own')$$, '23514', NULL, 'internal is only ever private');
SELECT throws_ok($$EXECUTE link('07', 'own_video', 'talk', 'public', 'third_party_link')$$, '23514', NULL, 'somebody else''s file is not kept here');
SELECT throws_ok($$EXECUTE link('01', 'web', 'press', 'public', 'own')$$, '23505', NULL, 'the same address once');
SELECT throws_ok($$INSERT INTO media_links (id, tenant_id, subject_type, subject_id, provider, url, role, title, rights_basis) VALUES (gen_random_uuid(), app_tenant(), 'artwork', gen_random_uuid(), 'web', 'javascript:alert(1)', 'press', 'x', 'own')$$, '23514', NULL, 'only https');
CREATE FUNCTION pg_temp.seen(p_story boolean) RETURNS text LANGUAGE sql AS $$ SELECT coalesce(string_agg(title, ' ' ORDER BY n), '') FROM public.public_links(NULL, '0a240000-0000-7000-8000-0000000000d1', p_story) WITH ORDINALITY AS x(id, provider, url, provider_ref, role, title, caption, language, transcript, captions, rights_basis, cover_key, n) $$;
SELECT is(pg_temp.seen(false), '02 04 01', 'the page: video, process, others; no story, private or internal ones');
SELECT is(pg_temp.seen(true), '03 02 04 01', 'the story page starts with the voice note');
SELECT is((SELECT count(*)::int FROM public_links('link-hub-test-one', NULL, false)), 3, 'by its address too');
SELECT is((SELECT cover_key FROM public_links(NULL, '0a240000-0000-7000-8000-0000000000d1', false) LIMIT 1), 'k/main', 'the main image is the cover');
UPDATE media_links SET cover_media_id = '0a240000-0000-7000-8000-0000000000e2', sort_order = 2 WHERE title = '02';
UPDATE media_links SET sort_order = 1 WHERE title = '01';
SELECT is((SELECT cover_key FROM public_links(NULL, '0a240000-0000-7000-8000-0000000000d1', false) WHERE title = '02'), 'k/cover', 'unless another one is chosen');
SELECT is(pg_temp.seen(false), '04 01 02', 'the gallery''s own order wins');
SELECT lives_ok($$DELETE FROM media WHERE id = '0a240000-0000-7000-8000-0000000000e2'$$, 'a cover can be deleted');
SELECT is((SELECT count(*)::int FROM media_links WHERE title = '02' AND cover_media_id IS NULL), 1, 'the link stays');
UPDATE media_links SET consent_withdrawn_at = now() WHERE title = '03';
SELECT is(pg_temp.seen(true), '04 01 02', 'a permission taken back works at once');

-- Plays
SELECT ok(link_played('TESTAB12', '0a240000-0000-7000-8000-000000000102', false), 'a start is counted');
SELECT ok(NOT link_played('TESTAB12', '0a240000-0000-7000-8000-000000000105', false) AND NOT link_played('TESTAB12', '0a240000-0000-7000-8000-000000000103', false) AND NOT link_played('NOTACODE', '0a240000-0000-7000-8000-000000000102', false), 'not of what visitors cannot see');
SELECT is((SELECT count(*)::int FROM link_events WHERE kind = 'played'), 1, 'one start');

-- Health
SELECT is((SELECT count(*)::int FROM links_to_check(100) WHERE url LIKE 'https://x.test/%'), 4, 'every address is due, own files are not');
SELECT is((SELECT count(*)::int FROM links_to_check(100) WHERE url LIKE 'https://x.test/%'), 0, 'then not for a day');
SELECT link_checked('0a240000-0000-7000-8000-000000000101', 'failed'), link_checked('0a240000-0000-7000-8000-000000000101', 'failed');
SELECT is(pg_temp.seen(false), '04 01 02', 'two failures change nothing');
SELECT link_checked('0a240000-0000-7000-8000-000000000101', 'ok'), link_checked('0a240000-0000-7000-8000-000000000101', 'gone'), link_checked('0a240000-0000-7000-8000-000000000101', 'gone');
SELECT is(pg_temp.seen(false), '04 01 02', 'and one success starts the count again');
SELECT link_checked('0a240000-0000-7000-8000-000000000101', 'gone'), link_checked('0a240000-0000-7000-8000-000000000101', 'gone');
SELECT is(pg_temp.seen(false), '04 02', 'the third in a row hides it');
SELECT is((SELECT health FROM media_links WHERE title = '01'), 'removed', 'as removed');
SELECT is((SELECT count(*)::int FROM outbox WHERE type = 'link.broken' AND aggregate_id = '0a240000-0000-7000-8000-000000000101'), 1, 'one email, not one a day');
SELECT link_checked('0a240000-0000-7000-8000-000000000101', 'ok');
SELECT is(pg_temp.seen(false), '04 01 02', 'and it comes back by itself');

UPDATE artworks SET published_at = NULL WHERE id = '0a240000-0000-7000-8000-0000000000d1';
SELECT is(pg_temp.seen(true), '', 'nothing of a work that is not public');
SELECT ok(NOT link_played('TESTAB12', '0a240000-0000-7000-8000-000000000102', false), 'and nothing to count');
SELECT set_config('app.tenant_id', '0a240000-0000-7000-8000-0000000000a2', true);
SELECT is((SELECT count(*)::int FROM media_links), 0, 'another gallery sees none');
UPDATE media_links SET title = 'x';
RESET ROLE;
SELECT is((SELECT count(*)::int FROM media_links WHERE title = 'x' AND tenant_id = '0a240000-0000-7000-8000-0000000000a1'), 0, 'nor changes any');
RESET ROLE;
SELECT ok(NOT has_function_privilege('anon', 'public_links(text, uuid, boolean)', 'EXECUTE') AND NOT has_function_privilege('authenticated', 'link_checked(uuid, text)', 'EXECUTE') AND NOT has_table_privilege('authenticated', 'media_links', 'SELECT'), 'closed to the hosted API''s roles');
SELECT * FROM finish();
ROLLBACK;
