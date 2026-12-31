-- DSC-002: one search for a name in Hindi and in the ways people write it in English.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(15);

SELECT is((SELECT string_agg(a, ', ') FROM (VALUES
    ('आशा राव', 'Asha Rao'), ('Aasha Rau', 'Asha Rao'), ('Asha Rao', 'आशा राव'), ('पिछवाई', 'Pichwai'), ('Pichhwai', 'Pichvai'), ('मधुबनी', 'Madhubani'), ('वारली', 'Warli'), ('रज़ा', 'Raza'),
    ('हुसैन', 'Hussain'), ('Husein', 'Husain'), ('जयपुर', 'Jaipur'), ('राजकुमार', 'Rajkumar'), ('चित्र', 'Chitra'), ('कृष्ण', 'Krishna'), ('Krishna', 'कृष्ण'), ('गायतोंडे', 'Gaitonde'), ('सूज़ा', 'Souza'),
    ('सिंह', 'Singh'), ('शर्मा', 'Sharma'), ('मुंबई', 'Mumbai'), ('जामिनी रॉय', 'Jamini Roy'), ('रेड्डी', 'Reddy'), ('नंदलाल बोस', 'Nandalal Bose'), ('ज्योति', 'Jyoti'), ('Pune', 'Poona'), ('José', 'Jose'), ('भूपेन खखर', 'Bhupen Khakhar')
    ) v(a, b) WHERE NOT coalesce(sound(a) LIKE ALL (sound_words(b)), false)), NULL, 'the same name in different spellings');
SELECT is((SELECT string_agg(a || '/' || b, ', ') FROM (VALUES ('Raza', 'Raja'), ('Dawn', 'Dusk'), ('Asha Rao', 'Usha Rao'), ('Monsoon', 'Soon'), ('Meera', 'Amir'), ('राम', 'Uma')) v(a, b)
            WHERE sound(a) LIKE ALL (sound_words(b))), NULL, 'other names stay apart');
SELECT ok(sound('Asha Rao, Pune') LIKE ALL (sound_words('rao asha')), 'words in any order');
SELECT ok(sound('Asha Rao') LIKE ALL (sound_words('works by ash')) IS NOT TRUE AND sound('Asha Rao') LIKE ALL (sound_words('by ash')), 'small words do not count, the beginning of one does');
SELECT is(sound_words('% _ .'), NULL, 'signs alone find nothing');
SELECT is(sound_words('of the'), NULL, 'nor do small words alone');
SELECT ok(sound(repeat('अ', 5000)) IS NOT NULL AND sound('🙂 作品') IS NOT NULL AND sound('') = '', 'odd text does not fail');

INSERT INTO tenants (id, name, slug, status) VALUES ('00000000-0000-0000-0000-00000000000a', 'Gallery A', 'test-gallery-a', 'active');
INSERT INTO gallery_profiles (id, tenant_id, slug, name, city, state) VALUES ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-00000000000a', 'test-a', 'Qalmkar Vexhouse', 'Pune', 'published');
INSERT INTO artists (id, tenant_id, name, also_known) VALUES ('00000000-0000-0000-0000-0000000006a0', '00000000-0000-0000-0000-00000000000a', 'Vexmira Khanolkar', 'Grandmother Zulpha');
INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, medium, status, published_at) VALUES
    ('00000000-0000-0000-0000-0000000007a1', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-1', 'test-a-1', 'Zyphora', 'Gouache', 'available', now()),
    ('00000000-0000-0000-0000-0000000007a2', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000006a0', 'A-2', 'test-a-2', 'Zyphora two', NULL, 'draft', NULL);
INSERT INTO exhibitions (id, tenant_id, slug, title, starts_on, ends_on, venue_name, venue_city, venue_timezone, published_at)
VALUES ('00000000-0000-0000-0000-0000000009a1', '00000000-0000-0000-0000-00000000000a', 'test-show', 'Zwooqta Nights', current_date + 5, current_date + 9, 'Hall', 'Pune', 'Asia/Kolkata', now());

GRANT USAGE ON SCHEMA extensions TO app;
GRANT app TO current_user WITH INHERIT FALSE, SET TRUE;
SET LOCAL ROLE app;
SELECT is((SELECT count(*)::int FROM listed_works WHERE sounds LIKE ALL (sound_words('zifora vexmira kalamkar'))), 0, 'every word has to be found');
SELECT is((SELECT string_agg(slug, ',') FROM listed_works WHERE sounds LIKE ALL (sound_words('zifora veksmira kalmkar'))), 'test-a-1', 'in the title, the artist or the gallery; drafts are not');
SELECT is((SELECT string_agg(slug, ',') FROM listed_works WHERE sounds LIKE ALL (sound_words('zulfa'))), 'test-a-1', 'by another name of the artist');
SELECT results_eq($$SELECT kind, name FROM public_suggest('zulfa')$$, $$VALUES ('artist'::text, 'Vexmira Khanolkar'::text)$$, 'which suggests the artist, not each of their works');
SELECT results_eq($$SELECT kind, slug FROM public_suggest('vexmira khanolkr')$$, $$VALUES ('artist'::text, 'vexmira-khanolkar'::text)$$, 'a misspelling is still close');
SELECT results_eq($$SELECT kind, slug FROM public_suggest('zvukta')$$, $$VALUES ('show'::text, 'test-show'::text)$$, 'shows are suggested');
SELECT is_empty($$SELECT 1 FROM public_suggest('🙂')$$, 'nothing for signs');
SELECT is((SELECT count(*)::int FROM information_schema.columns WHERE table_name LIKE 'listed%' AND column_name = 'also_known'), 0, 'other names are searched, not shown');

SELECT * FROM finish();
ROLLBACK;
