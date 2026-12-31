-- S-LNK-01, S-PUB-18, bible §20: videos, posts, press and voice notes about a work, where each may appear, and a daily
-- look at whether the address still works.
-- shortcut: only works have links; artists, shows and the gallery share the table when their pages show them.

CREATE TABLE media_links (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants (id),
    subject_type text NOT NULL CHECK (subject_type IN ('artwork', 'artist', 'show', 'gallery')),
    subject_id uuid NOT NULL,
    -- own_video and own_audio are the gallery's own files; provider_ref is then the storage key
    provider text NOT NULL CHECK (provider IN ('youtube', 'vimeo', 'soundcloud', 'spotify', 'apple_podcasts', 'sketchfab', 'instagram', 'facebook', 'tiktok', 'x', 'linkedin', 'pinterest', 'web', 'own_video', 'own_audio')),
    url text CHECK (url ~* '^https://' AND length(url) <= 2000),
    provider_ref text CHECK (length(provider_ref) <= 1000),
    role text NOT NULL CHECK (role IN ('process', 'voice', 'talk', 'installation', 'social', 'press', 'model_3d', 'literature', 'market_record', 'internal')),
    title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    caption text CHECK (length(caption) <= 1000),
    language text CHECK (language IN ('en', 'hi')),
    transcript text CHECK (length(transcript) <= 20000),
    captions text CHECK (length(captions) <= 200000), -- WebVTT, for the gallery's own videos
    cover_media_id uuid,
    visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'story', 'private', 'recipient')),
    rights_basis text NOT NULL CHECK (rights_basis IN ('own', 'artist_permitted', 'third_party_link')),
    consent_withdrawn_at timestamptz,
    sort_order int NOT NULL DEFAULT 0,
    health text NOT NULL DEFAULT 'ok' CHECK (health IN ('ok', 'broken', 'removed')),
    fail_count int NOT NULL DEFAULT 0,
    checked_at timestamptz,
    added_by uuid REFERENCES users (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (role <> 'internal' OR visibility = 'private'),
    CHECK ((provider IN ('own_video', 'own_audio')) = (url IS NULL)),
    -- a file somebody else owns is linked to, never kept here (§20.6)
    CHECK (url IS NOT NULL OR (provider_ref IS NOT NULL AND rights_basis <> 'third_party_link')),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, subject_type, subject_id, url),
    UNIQUE (tenant_id, subject_type, subject_id, provider_ref),
    FOREIGN KEY (tenant_id, cover_media_id) REFERENCES media (tenant_id, id) ON DELETE SET NULL (cover_media_id)
);
CREATE INDEX media_links_check_ix ON media_links (checked_at) WHERE url IS NOT NULL;
ALTER TABLE media_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_links FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON media_links USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
REVOKE ALL ON media_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON media_links TO app;

ALTER TABLE link_events DROP CONSTRAINT link_events_kind_check, ADD CHECK (kind IN ('scan', 'played')),
    ADD COLUMN media_link_id uuid,
    ADD FOREIGN KEY (tenant_id, media_link_id) REFERENCES media_links (tenant_id, id) ON DELETE SET NULL (media_link_id);
CREATE INDEX link_events_media_ix ON link_events (tenant_id, media_link_id) WHERE media_link_id IS NOT NULL;

-- §20.8 "work, voice note, video, process, other links", until the gallery puts them in its own order (sort_order from 1 on)
CREATE FUNCTION link_rank(p_role text, p_provider text) RETURNS int LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT CASE WHEN p_role = 'voice' THEN 0 WHEN p_role = 'process' THEN 2 WHEN p_role IN ('talk', 'installation') OR p_provider IN ('youtube', 'vimeo', 'own_video') THEN 1 ELSE 3 END
$$;

-- What visitors get of a work they can see: never a private link, one whose permission was taken back, or a dead one.
CREATE FUNCTION public_links(p_slug text, p_id uuid, p_story boolean) RETURNS TABLE (id uuid, provider text, url text, provider_ref text, role text, title text, caption text, language text, transcript text, captions text, rights_basis text, cover_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT l.id, l.provider, l.url, l.provider_ref, l.role, l.title, l.caption, l.language, l.transcript, l.captions, l.rights_basis,
           coalesce(c.storage_key, (SELECT m.storage_key FROM public.media m WHERE m.tenant_id = l.tenant_id AND m.subject_type = 'artwork' AND m.subject_id = l.subject_id AND m.kind = 'image' ORDER BY m.sort_order, m.id LIMIT 1))
      FROM public.artworks a JOIN public.media_links l ON l.tenant_id = a.tenant_id AND l.subject_type = 'artwork' AND l.subject_id = a.id
      LEFT JOIN public.media c ON c.tenant_id = l.tenant_id AND c.id = l.cover_media_id
     WHERE (a.slug = p_slug OR a.id = p_id) AND l.consent_withdrawn_at IS NULL AND l.health = 'ok'
       AND (l.visibility = 'public' OR (p_story AND l.visibility = 'story'))
       AND public.public_artwork(NULL, a.id)->>'slug' IS NOT NULL
     ORDER BY l.sort_order, public.link_rank(l.role, l.provider), l.id
$$;

-- A visitor to a story page started a video or a voice note.
CREATE FUNCTION link_played(p_code text, p_link uuid, p_is_bot boolean) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    WITH played AS (
        INSERT INTO public.link_events (tenant_id, code, kind, source, is_bot, media_link_id)
        SELECT s.tenant_id, s.code, 'played', 'direct', p_is_bot, p_link FROM public.short_links s
         WHERE s.code = p_code AND s.target_type = 'artwork' AND EXISTS (SELECT 1 FROM public.public_links(NULL, s.target_id, true) l WHERE l.id = p_link) RETURNING 1
    ) SELECT EXISTS (SELECT 1 FROM played)
$$;

-- §20.7: each address is looked at once a day; those that failed are looked at too, so one that comes back shows again.
CREATE FUNCTION links_to_check(p_limit int) RETURNS TABLE (id uuid, provider text, url text) LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.media_links l SET checked_at = now()
     WHERE l.id IN (SELECT x.id FROM public.media_links x JOIN public.tenants t ON t.id = x.tenant_id
                     WHERE x.url IS NOT NULL AND x.consent_withdrawn_at IS NULL AND t.status NOT IN ('suspended', 'closed')
                       AND (x.checked_at IS NULL OR x.checked_at < now() - interval '1 day')
                     ORDER BY x.checked_at NULLS FIRST LIMIT p_limit FOR UPDATE OF x SKIP LOCKED)
    RETURNING l.id, l.provider, l.url
$$;
-- Three failures in a row hide it and tell the person who added it, once.
CREATE FUNCTION link_checked(p_id uuid, p_result text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE l public.media_links;
BEGIN
    SELECT * INTO l FROM public.media_links WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;
    IF p_result = 'ok' THEN
        UPDATE public.media_links SET health = 'ok', fail_count = 0 WHERE id = p_id;
        RETURN;
    END IF;
    UPDATE public.media_links SET fail_count = l.fail_count + 1, health = CASE WHEN l.fail_count < 2 THEN l.health WHEN p_result = 'gone' THEN 'removed' ELSE 'broken' END WHERE id = p_id;
    IF l.health = 'ok' AND l.fail_count >= 2 THEN
        INSERT INTO public.outbox (event_id, tenant_id, type, aggregate_id, data) VALUES (gen_random_uuid(), l.tenant_id, 'link.broken', p_id, '{}');
    END IF;
END $$;

REVOKE ALL ON FUNCTION link_rank(text, text), public_links(text, uuid, boolean), link_played(text, uuid, boolean), links_to_check(int), link_checked(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION link_rank(text, text), public_links(text, uuid, boolean), link_played(text, uuid, boolean), links_to_check(int), link_checked(uuid, text) TO app;
