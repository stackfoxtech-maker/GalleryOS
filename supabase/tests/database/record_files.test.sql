-- Files with a work, an artist or a contact: one record each, tenant walls, never changed, and gone when a contact is erased.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(7);
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO artists (id, tenant_id, name) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Asha');
INSERT INTO contacts (id, tenant_id, full_name) VALUES
    ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera'),
    ('00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-00000000000b', 'Bina');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
SET LOCAL ROLE app;
CREATE FUNCTION pg_temp.file(artist uuid, contact uuid) RETURNS void LANGUAGE sql AS $$
    INSERT INTO record_files (id, tenant_id, artist_id, contact_id, file_name, mime, size, data_enc, uploaded_by)
    VALUES (gen_random_uuid(), app_tenant(), artist, contact, 'a.pdf', 'application/pdf', 1, '\x01', app_user()) $$;
SELECT lives_ok($$SELECT pg_temp.file('00000000-0000-0000-0000-0000000006a0', NULL), pg_temp.file(NULL, '00000000-0000-0000-0000-0000000008a1')$$, 'a file goes with a record');
SELECT throws_ok($$SELECT pg_temp.file('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-0000000008a1')$$, '23514', NULL, 'with one, not two');
SELECT throws_ok($$SELECT pg_temp.file(NULL, '00000000-0000-0000-0000-0000000008b1')$$, '23503', NULL, 'and not with another gallery''s');
SELECT throws_ok($$UPDATE record_files SET data_enc = '\x02'$$, '42501', NULL, 'its content cannot be changed');
SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000b', true);
SELECT is((SELECT count(*) FROM record_files), 0::bigint, 'another gallery does not see it');
RESET ROLE;

SELECT wipe_contact(ARRAY['00000000-0000-0000-0000-0000000008a1'::uuid]);
SELECT is((SELECT count(*) FROM record_files WHERE contact_id = '00000000-0000-0000-0000-0000000008a1'), 0::bigint, 'erasing a contact deletes their files');
SELECT is((SELECT count(*) FROM record_files WHERE artist_id = '00000000-0000-0000-0000-0000000006a0'), 1::bigint, 'and no others');
SELECT * FROM finish();
ROLLBACK;
