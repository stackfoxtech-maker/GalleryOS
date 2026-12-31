-- When to get back to a contact: a note needs a date, tenant walls hold, and erasing the contact clears it.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(5);
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;

INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
INSERT INTO tenants (id, name, slug) VALUES
    ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'gallery-a'),
    ('00000000-0000-0000-0000-00000000000b', 'Gallery B', 'gallery-b');
INSERT INTO contacts (id, tenant_id, full_name) VALUES
    ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-00000000000a', 'Meera'),
    ('00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-00000000000b', 'Bina');

SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-00000000000a', true), set_config('app.user_id', '00000000-0000-0000-0000-0000000000a1', true);
SET LOCAL ROLE app;
SELECT throws_ok($$UPDATE contacts SET follow_up_note = 'call' WHERE full_name = 'Meera'$$, '23514', NULL, 'a note needs a date');
SELECT lives_ok($$UPDATE contacts SET follow_up_on = '2027-03-01', follow_up_note = 'call'$$, 'a date and a note are kept');
RESET ROLE;
SELECT is((SELECT follow_up_on FROM contacts WHERE full_name = 'Bina'), NULL, 'another gallery''s contact is not touched');

-- The name must stay with an issued document or not: the follow-up goes either way.
SELECT wipe_contact(ARRAY['00000000-0000-0000-0000-0000000008a1'::uuid]);
SELECT is((SELECT follow_up_on FROM contacts WHERE id = '00000000-0000-0000-0000-0000000008a1'), NULL, 'erasing a contact clears the date');
SELECT is((SELECT follow_up_note FROM contacts WHERE id = '00000000-0000-0000-0000-0000000008a1'), NULL, 'and the note');
SELECT * FROM finish();
ROLLBACK;
