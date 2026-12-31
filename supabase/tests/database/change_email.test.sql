-- An address changed in Supabase Auth reaches public.users; a deleted account stays empty; nobody can change it from the app.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(5);
INSERT INTO auth.users (id, email) VALUES ('0e700000-0000-7000-8000-000000000001', 'before@example.com'), ('0e700000-0000-7000-8000-000000000002', 'gone@example.com');
UPDATE auth.users SET email = 'after@example.com' WHERE id = '0e700000-0000-7000-8000-000000000001';
SELECT is((SELECT email FROM users WHERE id = '0e700000-0000-7000-8000-000000000001'), 'after@example.com', 'the new address is copied');
SELECT is((SELECT email FROM users WHERE id = '0e700000-0000-7000-8000-000000000002'), 'gone@example.com', 'nobody else changes');
SELECT erase_account('0e700000-0000-7000-8000-000000000002');
SELECT is((SELECT email FROM users WHERE id = '0e700000-0000-7000-8000-000000000002'), NULL, 'an account can still be deleted');
UPDATE auth.users SET email = 'back@example.com' WHERE id = '0e700000-0000-7000-8000-000000000002';
SELECT is((SELECT email FROM users WHERE id = '0e700000-0000-7000-8000-000000000002'), NULL, 'and gets no address again');
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT throws_ok($$UPDATE users SET email = 'thief@example.com' WHERE id = '0e700000-0000-7000-8000-000000000001'$$, '42501', NULL, 'the app itself cannot');
SELECT * FROM finish();
ROLLBACK;
