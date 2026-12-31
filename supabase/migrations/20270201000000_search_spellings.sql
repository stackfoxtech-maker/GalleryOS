-- DSC-002, DSC-019, §13.1: names are found in Hindi and in other spellings: "आशा राव", "Aasha Rao" and "Asha Rau" are one search.

-- How a text sounds, roughly: Hindi letters in Latin ones, and one spelling for sounds that people write in several ways.
-- shortcut: Hindi script only; add the tables of other scripts here when galleries write in them.
CREATE FUNCTION sound(p_text text) RETURNS text LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE STRICT SET search_path = '' AS $$
DECLARE t text := lower(normalize(p_text, NFD));
BEGIN
    t := regexp_replace(t, U&'[\0300-\036F]', '', 'g'); -- accents
    -- Latin: ch, chh and Hindi च, छ are "C" until the end.
    t := regexp_replace(t, 'c+h+', 'C', 'g');
    t := regexp_replace(t, 'c(?=[eiy])', 's', 'g');
    t := translate(t, 'cqw', 'kkv');
    t := replace(replace(t, 'x', 'ks'), 'ph', 'f');
    t := regexp_replace(t, '([kgjtdbrs])h+', '\1', 'g');
    -- Hindi: every consonant carries a short "a" (ə) unless a vowel sign or a virama follows; it is silent at the end of a word and between two others.
    IF t ~ '[ऀ-ॿ]' THEN
        t := replace(replace(replace(replace(t, 'सिंह', 'sing'), 'मधुबनी', 'madubani'), 'ज्ञ', 'ग्य'), 'ज़', 'zə');
        t := regexp_replace(t, '[डढ]़', 'र', 'g');
        t := regexp_replace(replace(t, '़', ''), '([क-ह])', '\1ə', 'g');
        t := regexp_replace(t, 'ə([ा-्])', '\1', 'g');
        t := replace(t, '्', '');
        t := regexp_replace(t, 'ə(?=$|[[:space:][:punct:]।])', '', 'g');
        t := replace(replace(replace(replace(replace(replace(t, 'ऐ', 'ai'), 'ै', 'ai'), 'औ', 'au'), 'ौ', 'au'), 'ऋ', 'ri'), 'ृ', 'ri');
        t := translate(t, 'कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसहळ', 'kkggnCCjjnttddnttddnpfbbmyrlvssshl');
        t := translate(t, 'अआइईउऊएओऑऍािीुूेोॉॅँं।ः', 'aaiiuueooeaiiuueooenn ');
        t := regexp_replace(t, '([aeiouə][Cbdfghjklmnprstvyz])ə(?=[Cbdfghjklmnprstvyz][aeiou])', '\1', 'g');
        t := replace(t, 'ə', 'a');
    END IF;
    t := regexp_replace(t, 'ee|ei(?=e)', 'i', 'g');
    t := regexp_replace(t, 'oo|ou', 'u', 'g');
    t := regexp_replace(replace(t, 'ei', 'ai'), 'a[ou]', 'av', 'g');
    t := regexp_replace(t, 'y(?![aeiou])', 'i', 'g');
    t := regexp_replace(t, 'n(?=[pb])', 'm', 'g');
    t := regexp_replace(t, '([[:alpha:]])\1+', '\1', 'g');
    t := btrim(regexp_replace(t, '[[:space:][:punct:]]+', ' ', 'g'));
    RETURN CASE WHEN t = '' THEN '' ELSE ' ' || lower(t) END;
END $$;

-- What each word of a search has to find at the start of a word; NULL when nothing is left to look for.
CREATE FUNCTION sound_words(p_q text) RETURNS text[] LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = '' AS $$
    -- "Chitra" is चित्र, without the last a; "Poona" is Pune.
    SELECT array_agg('% ' || CASE WHEN length(w) > 3 THEN regexp_replace(w, '[ae]$', '') ELSE w END || '%')
      FROM regexp_split_to_table(btrim(public.sound(p_q)), ' ') w
     WHERE length(w) > 1 AND w NOT IN ('bi','te','of','in','and','from','ka','ki','ke','men','se','aur') $$;
REVOKE ALL ON FUNCTION sound(text), sound_words(text) FROM PUBLIC, anon, authenticated;
-- Whoever writes a name works out its sound.
GRANT EXECUTE ON FUNCTION sound(text), sound_words(text) TO app, app_worker, app_platform, service_role;

-- Names that spelling rules cannot guess: "M. F. Husain, Maqbool Fida Husain".
ALTER TABLE artists ADD COLUMN also_known text CHECK (length(also_known) <= 300),
    ADD COLUMN sounds text GENERATED ALWAYS AS (sound(name) || sound(coalesce(also_known, ''))) STORED;
ALTER TABLE gallery_profiles ADD COLUMN also_known text CHECK (length(also_known) <= 300),
    ADD COLUMN sounds text GENERATED ALWAYS AS (sound(name) || sound(coalesce(also_known, ''))) STORED;
GRANT UPDATE (also_known) ON gallery_profiles TO app;
ALTER TABLE artworks ADD COLUMN sounds text GENERATED ALWAYS AS (sound(title) || sound(coalesce(medium, ''))) STORED;
ALTER TABLE exhibitions ADD COLUMN sounds text GENERATED ALWAYS AS (sound(title) || sound(coalesce(curator, ''))) STORED;

-- As before, with how the names sound.
CREATE OR REPLACE VIEW listed_galleries AS
SELECT p.id, p.tenant_id, p.slug, p.name, p.city, p.state, p.verification_level, p.quality_score, p.about, p.phone, p.email, p.website, p.whatsapp, p.instagram,
       p.specialisms, p.by_appointment, p.places, p.highlights, p.cover_key, p.cover_alt, p.logo_key, p.published_at, coalesce(t.languages, '{}') AS languages, p.sounds
  FROM gallery_profiles p LEFT JOIN tenants t ON t.id = p.tenant_id
 WHERE p.state IN ('published','unclaimed') AND p.removed_at IS NULL AND (t.id IS NULL OR t.status NOT IN ('suspended','closed'))
   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'gallery' AND l.target_id = p.id AND l.effect = 'removed');

CREATE OR REPLACE VIEW listed_works AS
SELECT a.id, a.tenant_id, a.artist_id, a.slug, a.title, a.year_made, a.medium, a.category, a.height_mm, a.width_mm, a.depth_mm, a.status, a.published_at, a.currency,
       CASE WHEN a.price_visibility = 'public' AND a.status = 'available' THEN a.retail_price_minor END AS price_minor,
       r.name AS artist_name, i.slug AS artist_slug, g.id AS gallery_id, g.slug AS gallery_slug, g.name AS gallery_name, g.city, g.verification_level,
       m.storage_key AS image_key, m.alt_text AS image_alt, m.width_px AS image_width, m.height_px AS image_height, g.quality_score, a.updated_at,
       3 * (SELECT count(*)::int FROM enquiries e WHERE e.tenant_id = a.tenant_id AND e.artwork_id = a.id AND e.created_at > now() - interval '14 days')
         + (SELECT count(*)::int FROM saves s WHERE s.artwork_id = a.id AND s.created_at > now() - interval '14 days') AS heat,
       a.sounds || r.sounds || g.sounds AS sounds
  FROM artworks a JOIN listed_galleries g ON g.tenant_id = a.tenant_id JOIN artists r ON r.tenant_id = a.tenant_id AND r.id = a.artist_id
  JOIN artist_identities i ON i.id = r.identity_id
  LEFT JOIN LATERAL (SELECT storage_key, alt_text, width_px, height_px FROM media
                      WHERE tenant_id = a.tenant_id AND subject_type = 'artwork' AND subject_id = a.id AND kind = 'image' AND media_open(media) ORDER BY sort_order, id LIMIT 1) m ON true
 WHERE a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')
   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'artwork' AND l.target_id = a.id AND l.effect IN ('removed','restricted'));

CREATE OR REPLACE VIEW listed_shows AS
SELECT s.id, s.tenant_id, s.slug, s.title, s.curator, s.statement, s.credits, s.starts_on, s.ends_on, s.preview_on, s.opening_at, s.published_at,
       g.slug AS gallery_slug, g.name AS gallery_name, g.verification_level, v.place, v.place->>'city' AS city, d.today,
       CASE WHEN d.today < s.starts_on THEN 'upcoming' WHEN d.today > s.ends_on THEN 'past' ELSE 'open' END AS state,
       d.today >= coalesce(s.preview_on, s.starts_on) AS works_shown,
       today_in(v.place->>'timezone', s.opening_at) = d.today AS opens_today, m.storage_key AS image_key, m.alt_text AS image_alt, s.sounds || g.sounds AS sounds
  FROM exhibitions s JOIN listed_galleries g ON g.tenant_id = s.tenant_id
 CROSS JOIN LATERAL (SELECT coalesce((SELECT x.value - 'id' FROM jsonb_array_elements(g.places) x WHERE x.value->>'id' = s.place_id AND x.value->>'address' <> '' LIMIT 1),
         jsonb_build_object('name', s.venue_name, 'address', s.venue_address, 'city', s.venue_city, 'timezone', s.venue_timezone, 'hours', '{}'::jsonb, 'closed', '[]'::jsonb, 'access', '[]'::jsonb)) AS place) v
 CROSS JOIN LATERAL (SELECT today_in(v.place->>'timezone') AS today) d
  LEFT JOIN LATERAL (SELECT storage_key, alt_text FROM media WHERE tenant_id = s.tenant_id AND subject_type = 'show' AND subject_id = s.id AND kind = 'image' ORDER BY sort_order, id LIMIT 1) m ON true
 WHERE s.published_at IS NOT NULL AND s.cancelled_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'show' AND l.target_id = s.id AND l.effect = 'removed');

CREATE OR REPLACE VIEW listed_artists AS
SELECT i.id AS identity_id, i.slug, r.id AS artist_id, r.tenant_id, r.name, r.birth_year, r.bio, r.created_at, g.slug AS gallery_slug, g.name AS gallery_name, g.city AS gallery_city, w.works,
       r.death_year, r.city, r.website, r.instagram, r.representation = 'represented' AS represented, m.storage_key AS portrait_key, m.alt_text AS portrait_alt, m.credit AS portrait_credit, r.sounds
  FROM artists r JOIN artist_identities i ON i.id = r.identity_id JOIN listed_galleries g ON g.tenant_id = r.tenant_id
  JOIN LATERAL (SELECT count(*)::int AS works FROM artworks a
                 WHERE a.tenant_id = r.tenant_id AND a.artist_id = r.id AND a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')
                   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'artwork' AND l.target_id = a.id AND l.effect IN ('removed','restricted'))) w ON w.works > 0
  LEFT JOIN LATERAL (SELECT storage_key, alt_text, credit FROM media WHERE tenant_id = r.tenant_id AND subject_type = 'artist' AND subject_id = r.id AND kind = 'image' AND media_open(media)
                      ORDER BY sort_order, id LIMIT 1) m ON true;

-- shortcut: reads every public name; use a search index when there are more than a few thousand works.
-- Names close to what was typed, or that sound like it; now shows too.
CREATE OR REPLACE FUNCTION public_suggest(p_q text) RETURNS TABLE (kind text, name text, slug text, score real)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH q AS MATERIALIZED (SELECT public.sound_words(p_q) AS words),
    x AS (
        SELECT 'artist' AS kind, min(l.name) AS name, l.slug, max(extensions.word_similarity(p_q, l.name)) AS near, bool_or(l.sounds LIKE ALL (q.words)) AS sounds FROM public.listed_artists l, q GROUP BY l.slug
        UNION ALL SELECT 'gallery', l.name, l.slug, extensions.word_similarity(p_q, l.name), l.sounds LIKE ALL (q.words) FROM public.listed_galleries l, q
        UNION ALL SELECT 'show', l.title, l.slug, extensions.word_similarity(p_q, l.title), l.sounds LIKE ALL (q.words) FROM public.listed_shows l, q WHERE l.state <> 'past'
        UNION ALL SELECT 'work', l.title, l.slug, extensions.word_similarity(p_q, l.title), l.sounds LIKE ALL (q.words) AND public.sound(l.title) LIKE ANY (q.words) FROM public.listed_works l, q)
    SELECT x.kind, x.name, x.slug, greatest(x.near, CASE WHEN x.sounds THEN 0.9 END)::real AS score FROM x
     WHERE x.near > 0.4 OR x.sounds ORDER BY 4 DESC, length(x.name), x.name LIMIT 8
$$;

-- As before, with the other names; a generated column cannot be put back by hand.
CREATE OR REPLACE FUNCTION take_over_listing(p_claim uuid, p_appeal interval) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.listing_claims; l public.gallery_profiles; d public.gallery_profiles;
BEGIN
    SELECT * INTO STRICT c FROM public.listing_claims WHERE id = p_claim FOR UPDATE;
    SELECT * INTO STRICT l FROM public.gallery_profiles WHERE id = c.profile_id FOR UPDATE;
    IF c.status NOT IN ('waiting','more_info') OR l.state <> 'unclaimed' OR l.removed_at IS NOT NULL THEN
        RAISE EXCEPTION 'listing_not_free' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO d FROM public.gallery_profiles WHERE tenant_id = c.tenant_id FOR UPDATE;
    IF FOUND THEN
        IF d.state <> 'draft' THEN RAISE EXCEPTION 'has_own_page' USING ERRCODE = 'check_violation'; END IF;
        DELETE FROM public.gallery_profiles WHERE id = d.id;
    END IF;
    UPDATE public.gallery_profiles SET tenant_id = c.tenant_id, state = 'draft', verification_level = 1, about = d.about, phone = d.phone, email = d.email,
           website = coalesce(d.website, l.website), whatsapp = d.whatsapp, instagram = d.instagram, also_known = coalesce(d.also_known, l.also_known),
           specialisms = CASE WHEN d.specialisms <> '{}' THEN d.specialisms ELSE l.specialisms END, by_appointment = coalesce(d.by_appointment, l.by_appointment),
           places = CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(d.places) x WHERE x->>'address' <> '') THEN d.places ELSE l.places END,
           highlights = coalesce(d.highlights, '{}'), cover_key = d.cover_key, cover_alt = d.cover_alt, logo_key = d.logo_key, version = l.version + 1, updated_at = now()
     WHERE id = l.id;
    UPDATE public.listing_claims SET status = 'approved', reversible_until = now() + p_appeal, listing_before = to_jsonb(l),
           draft_before = CASE WHEN d.id IS NOT NULL THEN to_jsonb(d) END WHERE id = p_claim;
END $$;

CREATE OR REPLACE FUNCTION give_back_listing(p_claim uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.listing_claims; b public.gallery_profiles; cols text;
BEGIN
    SELECT * INTO STRICT c FROM public.listing_claims WHERE id = p_claim FOR UPDATE;
    b := jsonb_populate_record(NULL::public.gallery_profiles, c.listing_before);
    IF c.status <> 'approved' OR c.reversible_until < now() THEN RAISE EXCEPTION 'not_reversible' USING ERRCODE = 'check_violation'; END IF;
    UPDATE public.gallery_profiles SET tenant_id = NULL, state = 'unclaimed', verification_level = 0, name = b.name, city = b.city, about = b.about, phone = b.phone,
           email = b.email, website = b.website, whatsapp = b.whatsapp, instagram = b.instagram, also_known = b.also_known, specialisms = b.specialisms, by_appointment = b.by_appointment,
           places = b.places, highlights = '{}', cover_key = b.cover_key, cover_alt = b.cover_alt, logo_key = b.logo_key, pending = NULL, submitted_at = NULL,
           review_note = NULL, published_at = b.published_at, quality_score = 0, version = version + 1, updated_at = now()
     WHERE id = c.profile_id AND tenant_id = c.tenant_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_reversible' USING ERRCODE = 'check_violation'; END IF;
    IF c.draft_before IS NOT NULL THEN
        -- Every column but the one that is worked out.
        SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols FROM pg_catalog.pg_attribute
         WHERE attrelid = 'public.gallery_profiles'::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = '';
        EXECUTE format('INSERT INTO public.gallery_profiles (%1$s) SELECT %1$s FROM jsonb_populate_record(NULL::public.gallery_profiles, $1)', cols) USING c.draft_before;
    END IF;
    UPDATE public.listing_claims SET status = 'reversed' WHERE id = p_claim;
END $$;
