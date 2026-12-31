-- S-PUB-07, S-PUB-09, S-ART-02: videos, posts and press about an artist or a show, in the table that works' links are in.

-- What visitors get: never a private link, one whose permission was taken back, or a dead one. An artist's come from every
-- gallery that lists them. Before a show's preview day, pictures of its works in a video would be too early.
CREATE FUNCTION public_profile_links(p_type text, p_slug text) RETURNS TABLE (id uuid, provider text, url text, provider_ref text, role text, title text, caption text, language text, transcript text, captions text, rights_basis text, cover_key text, gallery text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT l.id, l.provider, l.url, l.provider_ref, l.role, l.title, l.caption, l.language, l.transcript, l.captions, l.rights_basis,
           coalesce(c.storage_key, (SELECT m.storage_key FROM public.media m WHERE m.tenant_id = l.tenant_id AND m.subject_type = l.subject_type AND m.subject_id = l.subject_id AND m.kind = 'image' AND public.media_open(m) ORDER BY m.sort_order, m.id LIMIT 1)),
           s.gallery
      FROM (SELECT a.tenant_id, a.artist_id AS id, a.gallery_name AS gallery, true AS works_shown, a.created_at FROM public.listed_artists a WHERE p_type = 'artist' AND a.slug = p_slug
            UNION ALL SELECT x.tenant_id, x.id, x.gallery_name, x.works_shown, NULL FROM public.listed_shows x WHERE p_type = 'show' AND x.slug = p_slug) s
      JOIN public.media_links l ON l.tenant_id = s.tenant_id AND l.subject_type = p_type AND l.subject_id = s.id
      LEFT JOIN public.media c ON c.tenant_id = l.tenant_id AND c.id = l.cover_media_id AND public.media_open(c)
     WHERE l.consent_withdrawn_at IS NULL AND l.health = 'ok' AND l.visibility = 'public' AND (s.works_shown OR l.role NOT IN ('installation', 'process', 'model_3d'))
     ORDER BY s.created_at, s.id, l.sort_order, public.link_rank(l.role, l.provider), l.id LIMIT 200
$$;
REVOKE ALL ON FUNCTION public_profile_links(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public_profile_links(text, text) TO app;

-- As before, but works with links, and artists with pictures or links, were used too: they stay.
CREATE OR REPLACE FUNCTION undo_import(p_import uuid) RETURNS int LANGUAGE plpgsql AS $$
DECLARE r record; kept int := 0;
BEGIN
    FOR r IN SELECT id, version > 1 OR EXISTS (SELECT 1 FROM media m WHERE m.subject_type = 'artwork' AND m.subject_id = a.id)
                    OR EXISTS (SELECT 1 FROM media_links l WHERE l.subject_type = 'artwork' AND l.subject_id = a.id)
                    OR EXISTS (SELECT 1 FROM short_links s WHERE s.target_id = a.id) AS used FROM artworks a WHERE import_id = p_import FOR UPDATE LOOP
        BEGIN
            IF r.used THEN kept := kept + 1; ELSE DELETE FROM artworks WHERE id = r.id; END IF;
        EXCEPTION WHEN foreign_key_violation THEN kept := kept + 1;
        END;
    END LOOP;
    FOR r IN SELECT id, edited_at IS NOT NULL AS used FROM contacts WHERE import_id = p_import FOR UPDATE LOOP
        BEGIN
            IF r.used THEN kept := kept + 1; ELSE DELETE FROM contacts WHERE id = r.id; END IF;
        EXCEPTION WHEN foreign_key_violation THEN kept := kept + 1;
        END;
    END LOOP;
    -- Artists the import added go when no work needs them; they are not counted, a name alone is no loss.
    FOR r IN SELECT id FROM artists a WHERE import_id = p_import AND bio IS NULL AND birth_year IS NULL
                AND NOT EXISTS (SELECT 1 FROM media m WHERE m.subject_type = 'artist' AND m.subject_id = a.id)
                AND NOT EXISTS (SELECT 1 FROM media_links l WHERE l.subject_type = 'artist' AND l.subject_id = a.id) LOOP
        BEGIN
            DELETE FROM artists WHERE id = r.id;
        EXCEPTION WHEN foreign_key_violation THEN NULL;
        END;
    END LOOP;
    RETURN kept;
END $$;
