-- The public artwork page (S-PUB-03): asking on WhatsApp names the work by the gallery's own number (CRX-004, SOC-013).
-- As before, with the gallery's WhatsApp number and the work's. Archiving unpublishes a work, so whether visitors ever saw it comes from the change log.
CREATE OR REPLACE FUNCTION public_artwork(p_slug text, p_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN a.status IN ('archived','returned') THEN jsonb_build_object('gone', true) ELSE
        jsonb_build_object(
            'slug', a.slug, 'title', a.title, 'year_made', a.year_made, 'medium', a.medium, 'about', a.about,
            'category', a.category, 'height_mm', a.height_mm, 'width_mm', a.width_mm, 'depth_mm', a.depth_mm,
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
