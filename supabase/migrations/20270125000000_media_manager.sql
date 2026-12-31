-- S-INV-04 the media manager: what each picture of a work shows, who may see it, and the right to use it.

ALTER TABLE media
    ADD COLUMN role text NOT NULL DEFAULT 'view' CHECK (role IN ('view','detail','back','signature','installation','condition')),
    ADD COLUMN visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
    -- Pictures of shows and posts are always public: whoever does not want one there takes it out.
    ADD CONSTRAINT media_private_only_of_works CHECK (visibility = 'public' OR subject_type = 'artwork');

-- The one rule for whether people outside the gallery may see a picture: not kept private, and the right to use it has not ended.
CREATE FUNCTION media_open(m media) RETURNS boolean LANGUAGE sql STABLE
RETURN m.visibility = 'public' AND (m.rights_expires_on IS NULL OR m.rights_expires_on >= (now() AT TIME ZONE 'Asia/Kolkata')::date);
REVOKE ALL ON FUNCTION media_open(media) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION media_open(media) TO app, app_platform;

-- Everything the public reads, as before, but only with open pictures.
CREATE OR REPLACE FUNCTION public_artwork(p_slug text, p_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN a.status IN ('archived','returned') THEN jsonb_build_object('gone', true) ELSE
        jsonb_build_object(
            'slug', a.slug, 'title', a.title, 'year_made', a.year_made, 'medium', a.medium, 'about', a.about,
            'category', a.category, 'height_mm', a.height_mm, 'width_mm', a.width_mm, 'depth_mm', a.depth_mm,
            'edition_size', a.edition_size, 'status', a.status, 'ai_declaration', a.ai_declaration,
            'label', (SELECT l.label FROM public.content_limits l WHERE l.target_type = 'artwork' AND l.target_id = a.id),
            'price', CASE WHEN a.price_visibility = 'public' AND a.status = 'available'
                          THEN jsonb_build_object('minor', a.retail_price_minor, 'currency', a.currency) END,
            'artist', jsonb_build_object('name', r.name, 'birth_year', r.birth_year, 'bio', r.bio, 'slug',
                (SELECT i.slug FROM public.artist_identities i WHERE i.id = r.identity_id AND g.id IS NOT NULL)),
            'gallery', jsonb_build_object('name', coalesce(g.name, t.name), 'slug', g.slug, 'verified', coalesce(g.verification_level, 0) >= 2),
            'images', coalesce((SELECT jsonb_agg(jsonb_build_object('key', m.storage_key, 'width', m.width_px,
                                    'height', m.height_px, 'role', m.role, 'alt', m.alt_text, 'credit', m.credit)
                                ORDER BY m.sort_order, m.id)
                       FROM public.media m WHERE m.tenant_id = a.tenant_id AND m.subject_type = 'artwork'
                        AND m.subject_id = a.id AND m.kind = 'image' AND public.media_open(m)), '[]'::jsonb))
    END
    FROM public.artworks a
    JOIN public.artists r ON r.tenant_id = a.tenant_id AND r.id = a.artist_id
    JOIN public.tenants t ON t.id = a.tenant_id
    LEFT JOIN public.listed_galleries g ON g.tenant_id = t.id
    LEFT JOIN public.gallery_profiles p ON p.tenant_id = t.id
    WHERE (a.slug = p_slug OR a.id = p_id) AND a.published_at IS NOT NULL AND a.status <> 'draft'
      AND t.status NOT IN ('suspended','closed') AND NOT public.taken_down('artwork', a.id) AND NOT public.taken_down('gallery', p.id)
$$;

CREATE OR REPLACE FUNCTION public_links(p_slug text, p_id uuid, p_story boolean) RETURNS TABLE (id uuid, provider text, url text, provider_ref text, role text, title text, caption text, language text, transcript text, captions text, rights_basis text, cover_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT l.id, l.provider, l.url, l.provider_ref, l.role, l.title, l.caption, l.language, l.transcript, l.captions, l.rights_basis,
           coalesce(c.storage_key, (SELECT m.storage_key FROM public.media m WHERE m.tenant_id = l.tenant_id AND m.subject_type = 'artwork' AND m.subject_id = l.subject_id AND m.kind = 'image' AND public.media_open(m) ORDER BY m.sort_order, m.id LIMIT 1))
      FROM public.artworks a JOIN public.media_links l ON l.tenant_id = a.tenant_id AND l.subject_type = 'artwork' AND l.subject_id = a.id
      LEFT JOIN public.media c ON c.tenant_id = l.tenant_id AND c.id = l.cover_media_id AND public.media_open(c)
     WHERE (a.slug = p_slug OR a.id = p_id) AND l.consent_withdrawn_at IS NULL AND l.health = 'ok'
       AND (l.visibility = 'public' OR (p_story AND l.visibility = 'story'))
       AND public.public_artwork(NULL, a.id)->>'slug' IS NOT NULL
     ORDER BY l.sort_order, public.link_rank(l.role, l.provider), l.id
$$;

CREATE OR REPLACE FUNCTION public_content_record(p_type text, p_key text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT to_jsonb(x) || jsonb_build_object('public', x.public AND NOT public.taken_down(p_type, x.id)) FROM (SELECT CASE WHEN p_key ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN p_key::uuid END AS id) k CROSS JOIN LATERAL (
        SELECT p.id, p.tenant_id, NULL::uuid AS author_id, 'Post by ' || t.name AS title, p.body AS text, '/p/' || p.id AS url, p.status = 'live' AS public,
               ARRAY(SELECT m.storage_key FROM public.media m WHERE m.tenant_id = p.tenant_id AND m.subject_type = 'post' AND m.subject_id = p.id ORDER BY m.sort_order, m.id) AS images
          FROM public.posts p JOIN public.tenants t ON t.id = p.tenant_id WHERE p_type = 'post' AND p.id = k.id AND p.status <> 'draft'
        UNION ALL
        SELECT c.id, NULL, c.author_id, 'Comment by ' || c.author_name, c.body, '/p/' || c.post_id || '#c-' || c.id, c.deleted_at IS NULL, '{}'
          FROM public.comments c WHERE p_type = 'comment' AND c.id = k.id
        UNION ALL
        SELECT a.id, a.tenant_id, NULL, a.title || ' by ' || r.name, a.about, '/artwork/' || a.slug, a.status NOT IN ('draft','archived','returned'),
               ARRAY(SELECT m.storage_key FROM public.media m WHERE m.tenant_id = a.tenant_id AND m.subject_type = 'artwork' AND m.subject_id = a.id AND public.media_open(m) ORDER BY m.sort_order, m.id)
          FROM public.artworks a JOIN public.artists r ON r.id = a.artist_id WHERE p_type = 'artwork' AND (a.slug = p_key OR a.id = k.id) AND a.published_at IS NOT NULL
        UNION ALL
        SELECT s.id, s.tenant_id, NULL, s.title, s.statement, '/show/' || s.slug, s.cancelled_at IS NULL,
               ARRAY(SELECT m.storage_key FROM public.media m WHERE m.tenant_id = s.tenant_id AND m.subject_type = 'show' AND m.subject_id = s.id ORDER BY m.sort_order, m.id)
          FROM public.exhibitions s WHERE p_type = 'show' AND (s.slug = p_key OR s.id = k.id) AND s.published_at IS NOT NULL
        UNION ALL
        SELECT g.id, g.tenant_id, NULL, g.name, g.about, '/g/' || g.slug, g.state IN ('published','unclaimed') AND g.removed_at IS NULL, array_remove(ARRAY[g.cover_key, g.logo_key], NULL)
          FROM public.gallery_profiles g WHERE p_type = 'gallery' AND (g.slug = p_key OR g.id = k.id) AND (g.published_at IS NOT NULL OR g.state = 'unclaimed')) x
$$;

CREATE OR REPLACE FUNCTION gallery_quality(p_tenant uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH p AS (SELECT * FROM public.gallery_profiles WHERE tenant_id = p_tenant),
    w AS (SELECT count(*) AS works, max(greatest(a.published_at, a.created_at)) AS newest,
                 count(*) FILTER (WHERE a.price_visibility IN ('public','band') AND a.retail_price_minor IS NOT NULL AND a.height_mm IS NOT NULL
                    AND a.width_mm IS NOT NULL AND a.medium IS NOT NULL
                    AND (SELECT count(*) FROM public.media m WHERE m.tenant_id = a.tenant_id AND m.subject_type = 'artwork' AND m.subject_id = a.id AND public.media_open(m)) >= 2) AS complete
            FROM public.artworks a WHERE a.tenant_id = p_tenant AND a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')),
    e AS (SELECT count(*) AS asked, count(first_reply_at) AS answered,
                 percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_reply_at - created_at) / 3600) AS hours
            FROM public.enquiries WHERE tenant_id = p_tenant AND created_at > now() - interval '90 days')
    SELECT jsonb_build_object(
        'profile', 4 * ((p.cover_key IS NOT NULL)::int + (length(coalesce(p.about, '')) >= 150)::int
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

CREATE OR REPLACE VIEW listed_works AS
SELECT a.id, a.tenant_id, a.artist_id, a.slug, a.title, a.year_made, a.medium, a.category, a.height_mm, a.width_mm, a.depth_mm, a.status, a.published_at, a.currency,
       CASE WHEN a.price_visibility = 'public' AND a.status = 'available' THEN a.retail_price_minor END AS price_minor,
       r.name AS artist_name, i.slug AS artist_slug, g.id AS gallery_id, g.slug AS gallery_slug, g.name AS gallery_name, g.city, g.verification_level,
       m.storage_key AS image_key, m.alt_text AS image_alt, m.width_px AS image_width, m.height_px AS image_height, g.quality_score, a.updated_at,
       3 * (SELECT count(*)::int FROM enquiries e WHERE e.tenant_id = a.tenant_id AND e.artwork_id = a.id AND e.created_at > now() - interval '14 days')
         + (SELECT count(*)::int FROM saves s WHERE s.artwork_id = a.id AND s.created_at > now() - interval '14 days') AS heat
  FROM artworks a JOIN listed_galleries g ON g.tenant_id = a.tenant_id JOIN artists r ON r.tenant_id = a.tenant_id AND r.id = a.artist_id
  JOIN artist_identities i ON i.id = r.identity_id
  LEFT JOIN LATERAL (SELECT storage_key, alt_text, width_px, height_px FROM media
                      WHERE tenant_id = a.tenant_id AND subject_type = 'artwork' AND subject_id = a.id AND kind = 'image' AND media_open(media) ORDER BY sort_order, id LIMIT 1) m ON true
 WHERE a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')
   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'artwork' AND l.target_id = a.id AND l.effect IN ('removed','restricted'));
