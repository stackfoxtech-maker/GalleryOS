-- The public network, part 1 (bible §11, §26.3 section 9; S-MKT-04, S-PUB-05, S-PUB-07): gallery profiles, one
-- public identity per artist, and the two views every public list reads.
-- Beyond the bible's gallery_profiles: the profile's own text, contacts, places and pictures, and `pending`. §11.1
-- keeps the previous version of a published profile visible while a new name or address is reviewed: the state stays
-- 'published' and the change waits in `pending` until platform staff decide.
-- shortcut: no lat/lng yet; add them with "near me" and distance sorting (R2a), which also need geocoding.

CREATE TABLE gallery_profiles (
    id uuid PRIMARY KEY,
    tenant_id uuid UNIQUE REFERENCES tenants,     -- null while unclaimed
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    name text NOT NULL CHECK (length(name) BETWEEN 2 AND 100),
    city text,
    state text NOT NULL DEFAULT 'draft' CHECK (state IN
        ('unclaimed','draft','pending_review','published','suspended')),
    verification_level int NOT NULL DEFAULT 0 CHECK (verification_level BETWEEN 0 AND 3),
    quality_score int NOT NULL DEFAULT 0 CHECK (quality_score BETWEEN 0 AND 100),
    about text,
    phone text,
    email text,
    website text CHECK (website ~ '^https?://'),
    whatsapp text,
    instagram text,
    specialisms text[] NOT NULL DEFAULT '{}',
    by_appointment boolean NOT NULL DEFAULT false,
    -- [{id, name, address, city, timezone, hours: {mon: ["11:00","19:00"]}, closed: [{from, to, reason}], access: [..]}]
    places jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(places) = 'array' AND jsonb_array_length(places) <= 10),
    highlights uuid[] NOT NULL DEFAULT '{}',      -- artwork ids; the views drop any that are not public
    cover_key text,
    cover_alt text,
    logo_key text,
    pending jsonb CHECK (jsonb_typeof(pending) = 'object'),   -- {name, city, places: {id: {address, city}}}
    submitted_at timestamptz,                     -- waiting for a decision since
    review_note text,                             -- why the last review said no
    published_at timestamptz,
    version int NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((state = 'unclaimed') = (tenant_id IS NULL))
);
CREATE INDEX gallery_profiles_waiting_ix ON gallery_profiles (submitted_at) WHERE submitted_at IS NOT NULL;

-- §11.1: only platform staff publish, suspend or bring back. A gallery may submit its draft, take it back, or take
-- its published profile down.
CREATE FUNCTION guard_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT pg_has_role(current_user, 'app', 'USAGE') THEN RETURN NEW; END IF; -- not acting for a gallery
    IF TG_OP = 'INSERT' AND NEW.state <> 'draft' OR TG_OP = 'UPDATE' AND NEW.state IS DISTINCT FROM OLD.state
       AND (OLD.state, NEW.state) NOT IN (('draft','pending_review'), ('pending_review','draft'), ('published','draft')) THEN
        RAISE EXCEPTION 'platform_only_state' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER profiles_state BEFORE INSERT OR UPDATE ON gallery_profiles
    FOR EACH ROW EXECUTE FUNCTION guard_profile();

ALTER TABLE gallery_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE gallery_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON gallery_profiles USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
CREATE POLICY profile_platform ON gallery_profiles FOR ALL TO app_platform USING (true) WITH CHECK (true);

GRANT SELECT ON gallery_profiles TO app, app_worker, app_platform;
GRANT INSERT (id, tenant_id, slug, name) ON gallery_profiles TO app;
GRANT UPDATE (name, city, state, about, phone, email, website, whatsapp, instagram, specialisms, by_appointment, places,
              highlights, cover_key, cover_alt, logo_key, pending, submitted_at, review_note, version, updated_at)
    ON gallery_profiles TO app;
GRANT INSERT, UPDATE ON gallery_profiles TO app_platform;

-- §11.5: one public identity per artist, shared by every gallery that shows them. It is only an address: name, years
-- and biography stay in each gallery's own record. Every new record starts with its own identity, and a person joins
-- two of them; nothing merges by itself.
CREATE TABLE artist_identities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE artist_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE artist_identities FORCE ROW LEVEL SECURITY;
-- A gallery sees the addresses of its own artists (artists has its own wall); others' come from the views below.
CREATE POLICY own_artists ON artist_identities FOR SELECT USING (EXISTS (SELECT 1 FROM artists r WHERE r.identity_id = artist_identities.id));
GRANT SELECT ON artist_identities TO app;

CREATE FUNCTION give_artist_identity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_base text := coalesce(nullif(trim(BOTH '-' FROM left(trim(BOTH '-' FROM regexp_replace(lower(regexp_replace(
        normalize(NEW.name, NFKD), '[\u0300-\u036f]', '', 'g')), '[^a-z0-9]+', '-', 'g')), 40)), ''), 'artist');
    v_slug text := v_base;
BEGIN
    WHILE NEW.identity_id IS NULL LOOP
        INSERT INTO public.artist_identities (slug) VALUES (v_slug) ON CONFLICT (slug) DO NOTHING RETURNING id INTO NEW.identity_id;
        v_slug := v_base || '-' || substr(md5(gen_random_uuid()::text), 1, 5);
    END LOOP;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION give_artist_identity() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER artists_identity BEFORE INSERT OR UPDATE OF identity_id ON artists
    FOR EACH ROW WHEN (NEW.identity_id IS NULL) EXECUTE FUNCTION give_artist_identity();
UPDATE artists SET identity_id = NULL;            -- gives every existing artist one
ALTER TABLE artists ALTER COLUMN identity_id SET NOT NULL,
    ADD FOREIGN KEY (identity_id) REFERENCES artist_identities;
CREATE INDEX artists_identity_ix ON artists (identity_id);

-- What anyone may read -----------------------------------------------------------------------------------------
-- These views run as their owner, past the tenant walls, so they are the wall for every public list: only what a
-- visitor may see goes in. The API may filter and sort them as it likes. tenant_id is for joins and is never sent out.

CREATE VIEW listed_galleries AS
SELECT p.id, p.tenant_id, p.slug, p.name, p.city, p.state, p.verification_level, p.quality_score, p.about, p.phone,
       p.email, p.website, p.whatsapp, p.instagram, p.specialisms, p.by_appointment, p.places, p.highlights,
       p.cover_key, p.cover_alt, p.logo_key, p.published_at, coalesce(t.languages, '{}') AS languages
  FROM gallery_profiles p LEFT JOIN tenants t ON t.id = p.tenant_id
 WHERE p.state IN ('published','unclaimed') AND (t.id IS NULL OR t.status NOT IN ('suspended','closed'));

CREATE VIEW listed_works AS
SELECT a.id, a.tenant_id, a.artist_id, a.slug, a.title, a.year_made, a.medium, a.category, a.height_mm, a.width_mm, a.depth_mm,
       a.status, a.published_at, a.currency,
       CASE WHEN a.price_visibility = 'public' AND a.status = 'available' THEN a.retail_price_minor END AS price_minor,
       r.name AS artist_name, i.slug AS artist_slug,
       g.id AS gallery_id, g.slug AS gallery_slug, g.name AS gallery_name, g.city, g.verification_level,
       m.storage_key AS image_key, m.alt_text AS image_alt, m.width_px AS image_width, m.height_px AS image_height
  FROM artworks a
  JOIN listed_galleries g ON g.tenant_id = a.tenant_id
  JOIN artists r ON r.tenant_id = a.tenant_id AND r.id = a.artist_id
  JOIN artist_identities i ON i.id = r.identity_id
  LEFT JOIN LATERAL (SELECT storage_key, alt_text, width_px, height_px FROM media
                      WHERE tenant_id = a.tenant_id AND subject_type = 'artwork' AND subject_id = a.id AND kind = 'image'
                      ORDER BY sort_order, id LIMIT 1) m ON true
 WHERE a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned');

-- One row for each gallery that shows an artist publicly.
CREATE VIEW listed_artists AS
SELECT i.id AS identity_id, i.slug, r.id AS artist_id, r.tenant_id, r.name, r.birth_year, r.bio, r.created_at,
       g.slug AS gallery_slug, g.name AS gallery_name, g.city AS gallery_city, w.works
  FROM artists r
  JOIN artist_identities i ON i.id = r.identity_id
  JOIN listed_galleries g ON g.tenant_id = r.tenant_id
  JOIN LATERAL (SELECT count(*)::int AS works FROM artworks a WHERE a.tenant_id = r.tenant_id AND a.artist_id = r.id
                   AND a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')) w ON w.works > 0;

CREATE INDEX artworks_public_ix ON artworks (published_at DESC) WHERE published_at IS NOT NULL;
GRANT SELECT ON listed_galleries, listed_works, listed_artists TO app;

-- §11.5 matching: public artists who may be the same person, for a person to confirm.
CREATE FUNCTION artist_matches(p_name text, p_birth_year int) RETURNS TABLE (identity_id uuid, slug text, name text, birth_year int, galleries text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT l.identity_id, l.slug, min(l.name), max(l.birth_year), string_agg(DISTINCT l.gallery_name, ', ')
      FROM public.listed_artists l
     WHERE extensions.similarity(l.name, p_name) > 0.45 AND (l.birth_year IS NULL OR p_birth_year IS NULL OR l.birth_year = p_birth_year)
     GROUP BY l.identity_id, l.slug ORDER BY max(extensions.similarity(l.name, p_name)) DESC, l.slug LIMIT 5
$$;
REVOKE ALL ON FUNCTION artist_matches(text, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION artist_matches(text, int) TO app;

-- §11.3 quality score, in its five parts. No enquiries yet gives half of the responsiveness points: neither proof.
-- shortcut: upheld reports do not lower trust yet; subtract them once moderation records them (S-ADM-04).
CREATE FUNCTION gallery_quality(p_tenant uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH p AS (SELECT * FROM public.gallery_profiles WHERE tenant_id = p_tenant),
    w AS (SELECT count(*) AS works, max(greatest(a.published_at, a.created_at)) AS newest,
                 count(*) FILTER (WHERE a.price_visibility IN ('public','band') AND a.retail_price_minor IS NOT NULL AND a.height_mm IS NOT NULL
                    AND a.width_mm IS NOT NULL AND a.medium IS NOT NULL
                    AND (SELECT count(*) FROM public.media m WHERE m.tenant_id = a.tenant_id AND m.subject_type = 'artwork' AND m.subject_id = a.id) >= 2) AS complete
            FROM public.artworks a WHERE a.tenant_id = p_tenant AND a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')),
    e AS (SELECT count(*) AS asked, count(first_reply_at) AS answered,
                 percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_reply_at - created_at) / 3600) AS hours
            FROM public.enquiries WHERE tenant_id = p_tenant AND created_at > now() - interval '90 days')
    SELECT jsonb_build_object(
        'profile', 4 * ((p.cover_key IS NOT NULL)::int + (length(p.about) >= 150)::int
                     + (EXISTS (SELECT 1 FROM jsonb_array_elements(p.places) x WHERE x->'hours' <> '{}'))::int
                     + (EXISTS (SELECT 1 FROM jsonb_array_elements(p.places) x WHERE x->>'address' <> ''))::int
                     + (coalesce(p.phone, p.email, p.whatsapp) IS NOT NULL)::int),
        'works', CASE WHEN w.works = 0 THEN 0 ELSE round(25.0 * w.complete / w.works) END,
        'freshness', CASE WHEN w.newest > now() - interval '30 days' THEN 20 WHEN w.newest > now() - interval '90 days' THEN 10 ELSE 0 END,
        'responsiveness', CASE WHEN e.asked = 0 THEN 10 ELSE round(10.0 * e.answered / e.asked)
                               + CASE WHEN e.hours <= 4 THEN 10 WHEN e.hours <= 24 THEN 7 WHEN e.hours <= 72 THEN 3 ELSE 0 END END,
        'trust', p.verification_level * 5,
        'published_works', w.works, 'complete_works', w.complete)
    FROM p, w, e
$$;
REVOKE ALL ON FUNCTION gallery_quality(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION gallery_quality(uuid) TO app;

-- S-PUB-03: the work's page now links to its gallery and artist when they have public pages.
CREATE OR REPLACE FUNCTION public_artwork(p_slug text, p_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN a.status IN ('archived','returned') THEN jsonb_build_object('gone', true) ELSE
        jsonb_build_object(
            'slug', a.slug, 'title', a.title, 'year_made', a.year_made, 'medium', a.medium, 'about', a.about,
            'category', a.category, 'height_mm', a.height_mm, 'width_mm', a.width_mm, 'depth_mm', a.depth_mm,
            'edition_size', a.edition_size, 'status', a.status, 'ai_declaration', a.ai_declaration,
            'price', CASE WHEN a.price_visibility = 'public' AND a.status = 'available'
                          THEN jsonb_build_object('minor', a.retail_price_minor, 'currency', a.currency) END,
            'artist', jsonb_build_object('name', r.name, 'birth_year', r.birth_year, 'bio', r.bio, 'slug',
                (SELECT i.slug FROM public.artist_identities i WHERE i.id = r.identity_id AND g.id IS NOT NULL)),
            'gallery', jsonb_build_object('name', coalesce(g.name, t.name), 'slug', g.slug, 'verified', coalesce(g.verification_level, 0) >= 2),
            'images', coalesce((SELECT jsonb_agg(jsonb_build_object('key', m.storage_key, 'width', m.width_px,
                                    'height', m.height_px, 'alt', m.alt_text, 'credit', m.credit)
                                ORDER BY m.sort_order, m.id)
                       FROM public.media m WHERE m.tenant_id = a.tenant_id AND m.subject_type = 'artwork'
                        AND m.subject_id = a.id AND m.kind = 'image'), '[]'::jsonb))
    END
    FROM public.artworks a
    JOIN public.artists r ON r.tenant_id = a.tenant_id AND r.id = a.artist_id
    JOIN public.tenants t ON t.id = a.tenant_id
    LEFT JOIN public.listed_galleries g ON g.tenant_id = t.id
    WHERE (a.slug = p_slug OR a.id = p_id) AND a.published_at IS NOT NULL AND a.status <> 'draft'
      AND t.status NOT IN ('suspended','closed')
$$;

-- S-PUB-05 "Message": a visitor may also write to a gallery without naming a work.
DROP FUNCTION enquiry_target(text);
CREATE FUNCTION enquiry_target(p_work text, p_gallery text DEFAULT NULL)
RETURNS TABLE (tenant_id uuid, artwork_id uuid, sent_today int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT x.tenant_id, x.artwork_id,
           (SELECT count(*)::int FROM public.enquiries e JOIN public.contacts c ON c.id = e.contact_id
             WHERE c.user_id = public.app_user() AND e.created_at > now() - interval '1 day')
      FROM (SELECT a.tenant_id, a.id AS artwork_id FROM public.artworks a JOIN public.tenants t ON t.id = a.tenant_id
             WHERE a.slug = p_work AND a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')
               AND t.status NOT IN ('suspended','closed')
            UNION ALL
            SELECT g.tenant_id, NULL FROM public.listed_galleries g WHERE p_work IS NULL AND g.slug = p_gallery AND g.state = 'published') x
$$;
REVOKE ALL ON FUNCTION enquiry_target(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION enquiry_target(text, text) TO app;
