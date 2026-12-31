-- Finding things on the public network (bible §9, §10.1, §11.4; S-PUB-01, S-PUB-02, S-PUB-04, S-PUB-13).
-- shortcut: PostgreSQL answers every list and search; add a search index when p95 passes 400 ms (S-PUB-02).

-- For sorting only, never sent out: the gallery's quality score, and `heat`, enquiries in the last two weeks (H7).
-- Saves join `heat` with collector accounts.
CREATE OR REPLACE VIEW listed_works AS
SELECT a.id, a.tenant_id, a.artist_id, a.slug, a.title, a.year_made, a.medium, a.category, a.height_mm, a.width_mm, a.depth_mm,
       a.status, a.published_at, a.currency,
       CASE WHEN a.price_visibility = 'public' AND a.status = 'available' THEN a.retail_price_minor END AS price_minor,
       r.name AS artist_name, i.slug AS artist_slug,
       g.id AS gallery_id, g.slug AS gallery_slug, g.name AS gallery_name, g.city, g.verification_level,
       m.storage_key AS image_key, m.alt_text AS image_alt, m.width_px AS image_width, m.height_px AS image_height,
       g.quality_score, a.updated_at,
       (SELECT count(*)::int FROM enquiries e WHERE e.tenant_id = a.tenant_id AND e.artwork_id = a.id AND e.created_at > now() - interval '14 days') AS heat
  FROM artworks a
  JOIN listed_galleries g ON g.tenant_id = a.tenant_id
  JOIN artists r ON r.tenant_id = a.tenant_id AND r.id = a.artist_id
  JOIN artist_identities i ON i.id = r.identity_id
  LEFT JOIN LATERAL (SELECT storage_key, alt_text, width_px, height_px FROM media
                      WHERE tenant_id = a.tenant_id AND subject_type = 'artwork' AND subject_id = a.id AND kind = 'image'
                      ORDER BY sort_order, id LIMIT 1) m ON true
 WHERE a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned');

CREATE INDEX enquiries_artwork_ix ON enquiries (tenant_id, artwork_id, created_at);

-- §11.3, as before except that a gallery without a text about itself had no score at all instead of a lower one.
CREATE OR REPLACE FUNCTION gallery_quality(p_tenant uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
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

-- §11.3 the stored score that lists sort by; the hourly job keeps it.
CREATE FUNCTION refresh_quality() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.gallery_profiles p SET quality_score = s.score
      FROM (SELECT g.id, (q->>'profile')::int + (q->>'works')::int + (q->>'freshness')::int + (q->>'responsiveness')::int + (q->>'trust')::int AS score
              FROM public.gallery_profiles g, public.gallery_quality(g.tenant_id) q WHERE g.state = 'published') s
     WHERE s.id = p.id AND p.quality_score <> s.score
$$;
REVOKE ALL ON FUNCTION refresh_quality() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION refresh_quality() TO app;

-- S-PUB-13 autocomplete and "did you mean": only names already on public pages, never what other people typed.
CREATE FUNCTION public_suggest(p_q text) RETURNS TABLE (kind text, name text, slug text, score real)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT * FROM (
        SELECT 'artist' AS kind, min(l.name) AS name, l.slug, max(extensions.word_similarity(p_q, l.name)) AS score FROM public.listed_artists l GROUP BY l.slug
        UNION ALL SELECT 'gallery', l.name, l.slug, extensions.word_similarity(p_q, l.name) FROM public.listed_galleries l
        UNION ALL SELECT 'work', l.title, l.slug, extensions.word_similarity(p_q, l.title) FROM public.listed_works l) x
     WHERE x.score > 0.4 ORDER BY x.score DESC, length(x.name), x.name LIMIT 8
$$;
REVOKE ALL ON FUNCTION public_suggest(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public_suggest(text) TO app;
