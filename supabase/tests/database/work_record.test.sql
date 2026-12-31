-- INV-014, PRV-001: a framed size is public, earlier owners only when the gallery says so.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(5);
GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
INSERT INTO auth.users (id, email) VALUES ('0a260000-0000-7000-8000-000000000001', 'record-one@x.test');
INSERT INTO tenants (id, name, slug, status) VALUES ('0a260000-0000-7000-8000-0000000000a1', 'Record One', 'record-one', 'active');
INSERT INTO artists (id, tenant_id, name) VALUES ('0a260000-0000-7000-8000-0000000000b1', '0a260000-0000-7000-8000-0000000000a1', 'Asha');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, category, status, published_at, framed_height_mm, provenance, exhibition_history) VALUES
    ('0a260000-0000-7000-8000-0000000000d1', '0a260000-0000-7000-8000-0000000000a1', '0a260000-0000-7000-8000-0000000000b1', 'R1', 'record-test-one', 'One', 'painting', 'available', now(), 950, 'Mr Private, Pune', 'Kochi, 2022');
SELECT set_config('app.tenant_id', '0a260000-0000-7000-8000-0000000000a1', true), set_config('app.user_id', '0a260000-0000-7000-8000-000000000001', true);
SET LOCAL ROLE app;
SELECT is(public_artwork('record-test-one')->>'framed_height_mm', '950', 'the framed size is on the page');
SELECT ok(public_artwork('record-test-one')::text NOT LIKE '%Private%' AND public_artwork('record-test-one')::text NOT LIKE '%Kochi%', 'its past is not');
UPDATE artworks SET history_public = true;
SELECT is(public_artwork('record-test-one')->>'provenance', 'Mr Private, Pune', 'until the gallery says so');
SELECT is(public_artwork('record-test-one')->>'exhibition_history', 'Kochi, 2022', 'both of them');
SELECT throws_ok($$UPDATE artworks SET framed_width_mm = 0$$, '23514', NULL, 'a frame has a size');
SELECT * FROM finish();
ROLLBACK;
