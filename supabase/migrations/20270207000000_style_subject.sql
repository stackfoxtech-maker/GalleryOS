-- Style and subject of a work, to browse by (S-PUB-02), and works without AI (DIG-008).
-- shortcut: one of each for a work, from fixed lists; a taxonomy kept by curators comes with FND-007 (R2).
ALTER TABLE artworks
    ADD COLUMN style text CHECK (style IN ('abstract','figurative','realist','impressionist','expressionist','surrealist','minimalist','conceptual','pop','neo_tantra','miniature','folk_tribal','classical')),
    ADD COLUMN subject text CHECK (subject IN ('portrait','people','daily_life','landscape','city_buildings','animals_plants','still_life','myth_faith','history_politics'));

-- As before, with style, subject and whether the gallery or a moderator says AI was used.
CREATE OR REPLACE VIEW listed_works AS
SELECT a.id, a.tenant_id, a.artist_id, a.slug, a.title, a.year_made, a.medium, a.category, a.height_mm, a.width_mm, a.depth_mm, a.status, a.published_at, a.currency,
       CASE WHEN a.price_visibility = 'public' AND a.status = 'available' THEN a.retail_price_minor END AS price_minor,
       r.name AS artist_name, i.slug AS artist_slug, g.id AS gallery_id, g.slug AS gallery_slug, g.name AS gallery_name, g.city, g.verification_level,
       m.storage_key AS image_key, m.alt_text AS image_alt, m.width_px AS image_width, m.height_px AS image_height, g.quality_score, a.updated_at,
       3 * (SELECT count(*)::int FROM enquiries e WHERE e.tenant_id = a.tenant_id AND e.artwork_id = a.id AND e.created_at > now() - interval '14 days')
         + (SELECT count(*)::int FROM saves s WHERE s.artwork_id = a.id AND s.created_at > now() - interval '14 days') AS heat,
       a.sounds || r.sounds || g.sounds AS sounds,
       a.style, a.subject,
       a.ai_declaration <> 'none' OR EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'artwork' AND l.target_id = a.id AND l.label = 'ai') AS ai_labelled
  FROM artworks a JOIN listed_galleries g ON g.tenant_id = a.tenant_id JOIN artists r ON r.tenant_id = a.tenant_id AND r.id = a.artist_id
  JOIN artist_identities i ON i.id = r.identity_id
  LEFT JOIN LATERAL (SELECT storage_key, alt_text, width_px, height_px FROM media
                      WHERE tenant_id = a.tenant_id AND subject_type = 'artwork' AND subject_id = a.id AND kind = 'image' AND media_open(media) ORDER BY sort_order, id LIMIT 1) m ON true
 WHERE a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')
   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'artwork' AND l.target_id = a.id AND l.effect IN ('removed','restricted'));

-- As before, with style and subject.
CREATE OR REPLACE FUNCTION public_artwork(p_slug text, p_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN a.status IN ('archived','returned') THEN jsonb_build_object('gone', true) ELSE
        jsonb_build_object(
            'slug', a.slug, 'title', a.title, 'year_made', a.year_made, 'medium', a.medium, 'about', a.about,
            'category', a.category, 'style', a.style, 'subject', a.subject, 'height_mm', a.height_mm, 'width_mm', a.width_mm, 'depth_mm', a.depth_mm,
            'framed_height_mm', a.framed_height_mm, 'framed_width_mm', a.framed_width_mm, 'framed_depth_mm', a.framed_depth_mm,
            'provenance', CASE WHEN a.history_public THEN a.provenance END, 'exhibition_history', CASE WHEN a.history_public THEN a.exhibition_history END,
            'edition_size', a.edition_size, 'status', a.status, 'ai_declaration', a.ai_declaration,
            'label', (SELECT l.label FROM public.content_limits l WHERE l.target_type = 'artwork' AND l.target_id = a.id),
            'price', CASE WHEN a.price_visibility = 'public' AND a.status = 'available'
                          THEN jsonb_build_object('minor', a.retail_price_minor, 'currency', a.currency) END,
            'artist', jsonb_build_object('name', r.name, 'birth_year', r.birth_year, 'bio', r.bio, 'slug',
                (SELECT i.slug FROM public.artist_identities i WHERE i.id = r.identity_id AND g.id IS NOT NULL)),
            'gallery', jsonb_build_object('name', coalesce(g.name, t.name), 'slug', g.slug, 'verified', coalesce(g.verification_level, 0) >= 2,
                'whatsapp', g.whatsapp),
            'code', a.inventory_no,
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
    WHERE (a.slug = p_slug OR a.id = p_id) AND a.status <> 'draft'
      AND (a.published_at IS NOT NULL OR (a.status = 'archived' AND EXISTS (
          SELECT 1 FROM public.audit_log l WHERE l.entity_id = a.id AND l.action = 'artwork.publish')))
      AND t.status NOT IN ('suspended','closed') AND NOT public.taken_down('artwork', a.id) AND NOT public.taken_down('gallery', p.id)
$$;
