-- Posts, follows and the feed (bible §12; S-MKT-07, S-PUB-14, S-PUB-15).
-- shortcut: only galleries post, to everyone. Artists' and collectors' posts, circles, video and stories add their columns when they ship.

CREATE TABLE posts (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    type text NOT NULL CHECK (type IN ('new_works','show_announcement','opening_tonight','installation_view','sold')),
    body text CHECK (length(body) <= 2200),
    show_id uuid,
    ai_declaration text NOT NULL DEFAULT 'none' CHECK (ai_declaration IN ('none','assisted','generated')),
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','live','held','removed')),
    system_key text,                                   -- what the platform made it for, once each: 'works:2027-01-05', 'show:…'
    created_by uuid REFERENCES users,
    publish_at timestamptz,
    edited_at timestamptz,                             -- the last change after publishing; visitors see the label
    likes int NOT NULL DEFAULT 0,                      -- kept by the triggers below
    impressions int NOT NULL DEFAULT 0,
    version int NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, system_key),
    FOREIGN KEY (tenant_id, show_id) REFERENCES exhibitions (tenant_id, id),
    CHECK (status = 'draft' OR publish_at IS NOT NULL)
);
CREATE INDEX posts_live_ix ON posts (publish_at DESC, id) WHERE status = 'live';
CREATE INDEX posts_tenant_ix ON posts (tenant_id, created_at DESC);

CREATE TABLE post_works (
    tenant_id uuid NOT NULL,
    post_id uuid NOT NULL,
    artwork_id uuid NOT NULL,
    position int NOT NULL,
    PRIMARY KEY (post_id, artwork_id),
    FOREIGN KEY (tenant_id, post_id) REFERENCES posts (tenant_id, id),
    FOREIGN KEY (tenant_id, artwork_id) REFERENCES artworks (tenant_id, id)
);
CREATE INDEX post_works_artwork_ix ON post_works (tenant_id, artwork_id);

ALTER TABLE media DROP CONSTRAINT media_subject_type_check,
    ADD CONSTRAINT media_subject_type_check CHECK (subject_type IN ('artwork','artist','show','gallery','condition','publication','post'));

-- Who follows what: a gallery is its profile, an artist the identity shared by galleries.
CREATE TABLE follows (
    follower_id uuid NOT NULL REFERENCES users,
    target_type text NOT NULL CHECK (target_type IN ('gallery','artist','show')),
    target_id uuid NOT NULL,
    muted boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (follower_id, target_type, target_id)
);
CREATE INDEX follows_target_ix ON follows (target_type, target_id);

-- 'hide' on a post is "show less of this"; on a gallery it blocks it.
CREATE TABLE reactions (
    user_id uuid NOT NULL REFERENCES users,
    target_type text NOT NULL CHECK (target_type IN ('post','gallery')),
    target_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('like','hide')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, target_type, target_id, kind),
    CHECK (target_type = 'post' OR kind = 'hide')
);

-- What each person was already shown, for ranking. Kept 14 days.
CREATE TABLE post_seen (
    user_id uuid NOT NULL REFERENCES users,
    post_id uuid NOT NULL REFERENCES posts,
    seen_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, post_id)
);
CREATE INDEX post_seen_ix ON post_seen (seen_at);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['posts','post_works','follows','reactions','post_seen'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['posts','post_works'] LOOP
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
    END LOOP;
END $$;
CREATE POLICY own ON follows USING (follower_id = app_user()) WITH CHECK (follower_id = app_user());
CREATE POLICY own ON reactions USING (user_id = app_user()) WITH CHECK (user_id = app_user());
CREATE POLICY own ON post_seen FOR SELECT USING (user_id = app_user());

GRANT SELECT ON posts, post_works TO app;
GRANT INSERT (id, tenant_id, type, body, show_id, ai_declaration, created_by) ON posts TO app;
GRANT UPDATE (type, body, show_id, ai_declaration, status, publish_at, edited_at, version, updated_at) ON posts TO app;
GRANT INSERT, UPDATE, DELETE ON post_works TO app;
GRANT SELECT, INSERT, DELETE ON follows, reactions TO app;
GRANT UPDATE (muted) ON follows TO app;
GRANT SELECT ON post_seen TO app;
GRANT SELECT ON posts, post_works TO app_worker;

CREATE FUNCTION count_post_like() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'INSERT' AND NEW.target_type = 'post' AND NEW.kind = 'like' THEN
        UPDATE public.posts SET likes = likes + 1 WHERE id = NEW.target_id;
    ELSIF TG_OP = 'DELETE' AND OLD.target_type = 'post' AND OLD.kind = 'like' THEN
        UPDATE public.posts SET likes = likes - 1 WHERE id = OLD.target_id;
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER reactions_count AFTER INSERT OR DELETE ON reactions FOR EACH ROW EXECUTE FUNCTION count_post_like();

-- §12.2 system posts. Publishing a work puts it in the gallery's post of that day; each work once, ever. A gallery that
-- removed the day's post hears no more of it. This runs wherever a work is published: by hand, in bulk or after approval.
CREATE FUNCTION announce_work() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_post uuid;
BEGIN
    IF EXISTS (SELECT 1 FROM public.post_works w JOIN public.posts p ON p.id = w.post_id
                WHERE w.tenant_id = NEW.tenant_id AND w.artwork_id = NEW.id AND p.type = 'new_works' AND p.system_key IS NOT NULL) THEN
        RETURN NULL;
    END IF;
    INSERT INTO public.posts (id, tenant_id, type, status, system_key, publish_at)
    VALUES (gen_random_uuid(), NEW.tenant_id, 'new_works', 'live', 'works:' || public.today_in('Asia/Kolkata'), now())
    ON CONFLICT (tenant_id, system_key) DO UPDATE SET updated_at = now() RETURNING id INTO v_post;
    INSERT INTO public.post_works (tenant_id, post_id, artwork_id, position)
    SELECT NEW.tenant_id, v_post, NEW.id, coalesce(max(position), 0) + 1 FROM public.post_works WHERE post_id = v_post;
    RETURN NULL;
END $$;
CREATE TRIGGER artworks_announce AFTER UPDATE OF published_at ON artworks FOR EACH ROW
    WHEN (OLD.published_at IS NULL AND NEW.published_at IS NOT NULL) EXECUTE FUNCTION announce_work();

CREATE FUNCTION announce_show() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.ends_on >= public.today_in(NEW.venue_timezone) THEN
        INSERT INTO public.posts (id, tenant_id, type, show_id, status, system_key, publish_at)
        VALUES (gen_random_uuid(), NEW.tenant_id, 'show_announcement', NEW.id, 'live', 'show:' || NEW.id, now()) ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER exhibitions_announce AFTER UPDATE OF published_at ON exhibitions FOR EACH ROW
    WHEN (OLD.published_at IS NULL AND NEW.published_at IS NOT NULL) EXECUTE FUNCTION announce_show();

-- Public posts. A tag shows only what its own public page shows; a post left with nothing to show is not listed.
CREATE VIEW listed_post_works AS
SELECT pw.post_id, pw.position, w.*, r.identity_id
  FROM post_works pw JOIN listed_works w ON w.tenant_id = pw.tenant_id AND w.id = pw.artwork_id JOIN artists r ON r.id = w.artist_id;

CREATE VIEW listed_posts AS
SELECT p.id, p.tenant_id, p.type, p.body, p.ai_declaration, p.publish_at, p.edited_at, p.likes, p.impressions, s.id AS show_id, s.city AS show_city,
       p.ai_declaration <> 'none' OR EXISTS (SELECT 1 FROM post_works x JOIN artworks a ON a.tenant_id = x.tenant_id AND a.id = x.artwork_id
                                              WHERE x.post_id = p.id AND a.ai_declaration <> 'none') AS ai_labelled,
       g.id AS gallery_id, g.slug AS gallery_slug, g.name AS gallery_name, g.city, g.verification_level, g.logo_key,
       (SELECT count(*)::int FROM follows f WHERE f.target_type = 'gallery' AND f.target_id = g.id) AS followers
  FROM posts p JOIN listed_galleries g ON g.tenant_id = p.tenant_id LEFT JOIN listed_shows s ON s.id = p.show_id
 WHERE p.status = 'live' AND p.publish_at <= now()
   AND (s.id IS NOT NULL OR (p.system_key IS NULL AND p.body IS NOT NULL)
        OR EXISTS (SELECT 1 FROM listed_post_works w WHERE w.post_id = p.id)
        OR EXISTS (SELECT 1 FROM media m WHERE m.tenant_id = p.tenant_id AND m.subject_type = 'post' AND m.subject_id = p.id));

CREATE VIEW listed_post_images AS
SELECT m.subject_id AS post_id, m.id, m.sort_order, m.storage_key AS image_key, m.alt_text AS image_alt, m.credit, m.width_px, m.height_px
  FROM media m JOIN posts p ON p.tenant_id = m.tenant_id AND p.id = m.subject_id AND p.status = 'live'
 WHERE m.subject_type = 'post' AND m.kind = 'image';
GRANT SELECT ON listed_posts, listed_post_works, listed_post_images TO app, app_platform;

-- Hourly: a post on the day a show opens, and forgetting who saw what.
CREATE FUNCTION tend_feed() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    INSERT INTO public.posts (id, tenant_id, type, show_id, status, system_key, publish_at)
    SELECT gen_random_uuid(), s.tenant_id, 'opening_tonight', s.id, 'live', 'opening:' || s.id, now()
      FROM public.listed_shows s WHERE s.opening_at BETWEEN now() AND now() + interval '12 hours' AND s.opens_today
    ON CONFLICT DO NOTHING;
    DELETE FROM public.post_seen WHERE seen_at < now() - interval '14 days';
$$;

-- The signed-in person was shown these posts.
CREATE FUNCTION posts_shown(p_posts uuid[]) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    WITH shown AS (SELECT p.id FROM public.listed_posts p WHERE p.id = ANY (p_posts) AND public.app_user() IS NOT NULL ORDER BY p.id),
    first AS (INSERT INTO public.post_seen (user_id, post_id) SELECT public.app_user(), id FROM shown ON CONFLICT DO NOTHING RETURNING post_id)
    UPDATE public.posts SET impressions = impressions + 1 WHERE id IN (SELECT post_id FROM first);
$$;
REVOKE ALL ON FUNCTION tend_feed(), posts_shown(uuid[]), count_post_like(), announce_work(), announce_show() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tend_feed(), posts_shown(uuid[]) TO app;
