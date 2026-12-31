-- Comments, reports and moderation (bible §12.10, §34; S-PUB-15, S-ADM-04; ADM-002, ADM-004).

-- Comments on posts, two levels deep --------------------------------------------------------------------------
ALTER TABLE posts ADD COLUMN comments_from text NOT NULL DEFAULT 'everyone' CHECK (comments_from IN ('everyone','followers','off'));
GRANT UPDATE (comments_from) ON posts TO app;

CREATE TABLE comments (
    id uuid PRIMARY KEY,
    post_id uuid NOT NULL REFERENCES posts,
    parent_id uuid,
    author_id uuid NOT NULL REFERENCES users,
    author_name text NOT NULL CHECK (length(author_name) BETWEEN 1 AND 60),  -- as they chose to appear here
    body text CHECK (length(body) <= 1000),
    created_at timestamptz NOT NULL DEFAULT now(),
    deleted_at timestamptz,
    UNIQUE (post_id, id),
    FOREIGN KEY (post_id, parent_id) REFERENCES comments (post_id, id),
    CHECK ((body IS NULL) = (deleted_at IS NOT NULL))
);
CREATE INDEX comments_post_ix ON comments (post_id, created_at);
CREATE INDEX comments_parent_ix ON comments (parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX comments_author_ix ON comments (author_id, created_at);

-- Reports and what was decided about them ------------------------------------------------------------------------
-- One open case per piece of content, however many people report it. The snapshot keeps what was reported, whatever its author changes later.
CREATE TABLE moderation_cases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    target_type text NOT NULL CHECK (target_type IN ('post','comment','artwork','show','gallery')),
    target_id uuid NOT NULL,
    tenant_id uuid REFERENCES tenants,                -- the gallery that answers for it
    author_id uuid REFERENCES users,                  -- the person, for a comment
    source text NOT NULL CHECK (source IN ('report','screen')),
    reason text NOT NULL,
    severity int NOT NULL CHECK (severity IN (1, 2, 3)),  -- 1 has a legal clock
    due_at timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','actioned','appealed','closed')),
    snapshot jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    escalated_at timestamptz,
    outcome text CHECK (outcome IN ('remove','restrict','label','dismiss')),
    label text,
    note text,                                        -- to the owner
    notify boolean NOT NULL DEFAULT true,             -- false when the law forbids telling them
    decided_by uuid REFERENCES users,
    decided_at timestamptz,
    appeal_text text,
    appealed_by uuid REFERENCES users,
    appealed_at timestamptz,
    review text CHECK (review IN ('upheld','restored')),
    review_note text,
    reviewed_by uuid REFERENCES users,
    reviewed_at timestamptz,
    CHECK (status = 'open' OR (outcome IS NOT NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL)),
    CHECK (appealed_at IS NULL OR reviewed_by IS NULL OR reviewed_by <> decided_by)   -- ADM-004: a second reviewer
);
CREATE UNIQUE INDEX moderation_open_uq ON moderation_cases (target_type, target_id) WHERE status = 'open';
CREATE INDEX moderation_queue_ix ON moderation_cases (due_at) WHERE status IN ('open','appealed');
CREATE INDEX moderation_tenant_ix ON moderation_cases (tenant_id, decided_at) WHERE tenant_id IS NOT NULL;
CREATE INDEX moderation_author_ix ON moderation_cases (author_id, decided_at) WHERE author_id IS NOT NULL;

CREATE TABLE moderation_reports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL REFERENCES moderation_cases,
    reporter_id uuid NOT NULL REFERENCES users,
    reason text NOT NULL,
    note text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (case_id, reporter_id)
);
CREATE INDEX moderation_reports_reporter_ix ON moderation_reports (reporter_id, created_at);

-- What is limited now. The public views read this, so a gallery cannot undo it by changing its own record, and taking a
-- row away puts the content back exactly as it was.
CREATE TABLE content_limits (
    target_type text NOT NULL,
    target_id uuid NOT NULL,
    tenant_id uuid REFERENCES tenants,
    effect text CHECK (effect IN ('removed','restricted','held')),
    label text CHECK (label IN ('ai','sensitive')),
    title text NOT NULL,
    case_id uuid NOT NULL REFERENCES moderation_cases,
    since timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (target_type, target_id),
    CHECK (effect IS NOT NULL OR label IS NOT NULL)
);
CREATE INDEX content_limits_tenant_ix ON content_limits (tenant_id) WHERE tenant_id IS NOT NULL;
CREATE INDEX content_limits_case_ix ON content_limits (case_id);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['comments','moderation_cases','moderation_reports','content_limits'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['moderation_cases','moderation_reports','content_limits'] LOOP
        EXECUTE format('CREATE POLICY platform_all ON %I TO app_platform USING (true) WITH CHECK (true)', t);
    END LOOP;
END $$;
CREATE POLICY own ON comments TO app USING (author_id = app_user()) WITH CHECK (author_id = app_user());
CREATE POLICY tenant_isolation ON content_limits FOR SELECT TO app USING (tenant_id = app_tenant());

GRANT SELECT, INSERT (id, post_id, parent_id, author_id, author_name, body), UPDATE (body, deleted_at) ON comments TO app;
GRANT SELECT ON content_limits TO app;
GRANT SELECT, UPDATE ON moderation_cases TO app_platform;
GRANT SELECT ON moderation_reports TO app_platform;
GRANT SELECT, INSERT, UPDATE, DELETE ON content_limits TO app_platform;

-- What a visitor sees, without what was taken down ---------------------------------------------------------------
-- 'restricted' keeps the content's own page and takes it out of every list, search and feed.
CREATE OR REPLACE VIEW listed_galleries AS
SELECT p.id, p.tenant_id, p.slug, p.name, p.city, p.state, p.verification_level, p.quality_score, p.about, p.phone, p.email, p.website, p.whatsapp, p.instagram,
       p.specialisms, p.by_appointment, p.places, p.highlights, p.cover_key, p.cover_alt, p.logo_key, p.published_at, coalesce(t.languages, '{}') AS languages
  FROM gallery_profiles p LEFT JOIN tenants t ON t.id = p.tenant_id
 WHERE p.state IN ('published','unclaimed') AND p.removed_at IS NULL AND (t.id IS NULL OR t.status NOT IN ('suspended','closed'))
   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'gallery' AND l.target_id = p.id AND l.effect = 'removed');

CREATE OR REPLACE VIEW listed_works AS
SELECT a.id, a.tenant_id, a.artist_id, a.slug, a.title, a.year_made, a.medium, a.category, a.height_mm, a.width_mm, a.depth_mm, a.status, a.published_at, a.currency,
       CASE WHEN a.price_visibility = 'public' AND a.status = 'available' THEN a.retail_price_minor END AS price_minor,
       r.name AS artist_name, i.slug AS artist_slug, g.id AS gallery_id, g.slug AS gallery_slug, g.name AS gallery_name, g.city, g.verification_level,
       m.storage_key AS image_key, m.alt_text AS image_alt, m.width_px AS image_width, m.height_px AS image_height, g.quality_score, a.updated_at,
       (SELECT count(*)::int FROM enquiries e WHERE e.tenant_id = a.tenant_id AND e.artwork_id = a.id AND e.created_at > now() - interval '14 days') AS heat
  FROM artworks a JOIN listed_galleries g ON g.tenant_id = a.tenant_id JOIN artists r ON r.tenant_id = a.tenant_id AND r.id = a.artist_id
  JOIN artist_identities i ON i.id = r.identity_id
  LEFT JOIN LATERAL (SELECT storage_key, alt_text, width_px, height_px FROM media
                      WHERE tenant_id = a.tenant_id AND subject_type = 'artwork' AND subject_id = a.id AND kind = 'image' ORDER BY sort_order, id LIMIT 1) m ON true
 WHERE a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')
   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'artwork' AND l.target_id = a.id AND l.effect IN ('removed','restricted'));

CREATE OR REPLACE VIEW listed_artists AS
SELECT i.id AS identity_id, i.slug, r.id AS artist_id, r.tenant_id, r.name, r.birth_year, r.bio, r.created_at, g.slug AS gallery_slug, g.name AS gallery_name, g.city AS gallery_city, w.works
  FROM artists r JOIN artist_identities i ON i.id = r.identity_id JOIN listed_galleries g ON g.tenant_id = r.tenant_id
  JOIN LATERAL (SELECT count(*)::int AS works FROM artworks a
                 WHERE a.tenant_id = r.tenant_id AND a.artist_id = r.id AND a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')
                   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'artwork' AND l.target_id = a.id AND l.effect IN ('removed','restricted'))) w ON w.works > 0;

CREATE OR REPLACE VIEW listed_shows AS
SELECT s.id, s.tenant_id, s.slug, s.title, s.curator, s.statement, s.credits, s.starts_on, s.ends_on, s.preview_on, s.opening_at, s.published_at,
       g.slug AS gallery_slug, g.name AS gallery_name, g.verification_level, v.place, v.place->>'city' AS city, d.today,
       CASE WHEN d.today < s.starts_on THEN 'upcoming' WHEN d.today > s.ends_on THEN 'past' ELSE 'open' END AS state,
       d.today >= coalesce(s.preview_on, s.starts_on) AS works_shown,
       today_in(v.place->>'timezone', s.opening_at) = d.today AS opens_today, m.storage_key AS image_key, m.alt_text AS image_alt
  FROM exhibitions s JOIN listed_galleries g ON g.tenant_id = s.tenant_id
 CROSS JOIN LATERAL (SELECT coalesce((SELECT x.value - 'id' FROM jsonb_array_elements(g.places) x WHERE x.value->>'id' = s.place_id AND x.value->>'address' <> '' LIMIT 1),
         jsonb_build_object('name', s.venue_name, 'address', s.venue_address, 'city', s.venue_city, 'timezone', s.venue_timezone, 'hours', '{}'::jsonb, 'closed', '[]'::jsonb, 'access', '[]'::jsonb)) AS place) v
 CROSS JOIN LATERAL (SELECT today_in(v.place->>'timezone') AS today) d
  LEFT JOIN LATERAL (SELECT storage_key, alt_text FROM media WHERE tenant_id = s.tenant_id AND subject_type = 'show' AND subject_id = s.id AND kind = 'image' ORDER BY sort_order, id LIMIT 1) m ON true
 WHERE s.published_at IS NOT NULL AND s.cancelled_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'show' AND l.target_id = s.id AND l.effect = 'removed');

CREATE OR REPLACE VIEW listed_posts AS
SELECT p.id, p.tenant_id, p.type, p.body, p.ai_declaration, p.publish_at, p.edited_at, p.likes, p.impressions, s.id AS show_id, s.city AS show_city,
       p.ai_declaration <> 'none' OR coalesce(l.label = 'ai', false) OR EXISTS (
           SELECT 1 FROM post_works x JOIN artworks a ON a.tenant_id = x.tenant_id AND a.id = x.artwork_id
             LEFT JOIN content_limits w ON w.target_type = 'artwork' AND w.target_id = a.id AND w.label = 'ai'
            WHERE x.post_id = p.id AND (a.ai_declaration <> 'none' OR w.label IS NOT NULL)) AS ai_labelled,
       g.id AS gallery_id, g.slug AS gallery_slug, g.name AS gallery_name, g.city, g.verification_level, g.logo_key,
       (SELECT count(*)::int FROM follows f WHERE f.target_type = 'gallery' AND f.target_id = g.id) AS followers,
       coalesce(l.effect = 'restricted', false) AS restricted, l.label, p.comments_from,
       (SELECT count(*)::int FROM comments c WHERE c.post_id = p.id AND c.deleted_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM content_limits h WHERE h.target_type = 'comment' AND h.target_id = c.id AND h.effect IS NOT NULL)) AS comment_count
  FROM posts p JOIN listed_galleries g ON g.tenant_id = p.tenant_id LEFT JOIN listed_shows s ON s.id = p.show_id
  LEFT JOIN content_limits l ON l.target_type = 'post' AND l.target_id = p.id
 WHERE p.status = 'live' AND p.publish_at <= now() AND l.effect IS DISTINCT FROM 'removed'
   AND (s.id IS NOT NULL OR (p.system_key IS NULL AND p.body IS NOT NULL)
        OR EXISTS (SELECT 1 FROM listed_post_works w WHERE w.post_id = p.id)
        OR EXISTS (SELECT 1 FROM media m WHERE m.tenant_id = p.tenant_id AND m.subject_type = 'post' AND m.subject_id = p.id));

-- A comment held for review shows to its author alone. One that is gone keeps its place, empty, while it has replies.
CREATE VIEW listed_comments AS
WITH c AS (
    SELECT c.*, l.effect, c.deleted_at IS NOT NULL OR coalesce(l.effect = 'removed', false) AS gone
      FROM comments c LEFT JOIN content_limits l ON l.target_type = 'comment' AND l.target_id = c.id
)
SELECT c.id, c.post_id, c.parent_id, c.author_id, c.created_at, c.gone, coalesce(c.effect = 'held', false) AS held,
       CASE WHEN NOT c.gone THEN c.author_name END AS author, CASE WHEN NOT c.gone THEN c.body END AS body,
       NOT c.gone AND EXISTS (SELECT 1 FROM memberships m WHERE m.tenant_id = p.tenant_id AND m.user_id = c.author_id AND m.status = 'active') AS from_gallery
  FROM c JOIN listed_posts p ON p.id = c.post_id
 WHERE (c.effect IS DISTINCT FROM 'held' OR c.author_id = app_user())
   AND (NOT c.gone OR EXISTS (SELECT 1 FROM comments r LEFT JOIN content_limits l ON l.target_type = 'comment' AND l.target_id = r.id AND l.effect IS NOT NULL
                               WHERE r.parent_id = c.id AND r.deleted_at IS NULL AND l.effect IS NULL));
GRANT SELECT ON listed_comments TO app, app_platform;

-- A gallery's works have a page before the gallery itself does, so these look at the limits themselves.
CREATE FUNCTION taken_down(p_type text, p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (SELECT 1 FROM public.content_limits WHERE target_type = p_type AND target_id = p_id AND effect = 'removed')
$$;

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
                                    'height', m.height_px, 'alt', m.alt_text, 'credit', m.credit)
                                ORDER BY m.sort_order, m.id)
                       FROM public.media m WHERE m.tenant_id = a.tenant_id AND m.subject_type = 'artwork'
                        AND m.subject_id = a.id AND m.kind = 'image'), '[]'::jsonb))
    END
    FROM public.artworks a
    JOIN public.artists r ON r.tenant_id = a.tenant_id AND r.id = a.artist_id
    JOIN public.tenants t ON t.id = a.tenant_id
    LEFT JOIN public.listed_galleries g ON g.tenant_id = t.id
    LEFT JOIN public.gallery_profiles p ON p.tenant_id = t.id
    WHERE (a.slug = p_slug OR a.id = p_id) AND a.published_at IS NOT NULL AND a.status <> 'draft'
      AND t.status NOT IN ('suspended','closed') AND NOT public.taken_down('artwork', a.id) AND NOT public.taken_down('gallery', p.id)
$$;

CREATE OR REPLACE FUNCTION enquiry_target(p_work text, p_gallery text DEFAULT NULL) RETURNS TABLE (tenant_id uuid, artwork_id uuid, sent_today int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT x.tenant_id, x.artwork_id,
           (SELECT count(*)::int FROM public.enquiries e JOIN public.contacts c ON c.id = e.contact_id
             WHERE c.user_id = public.app_user() AND e.created_at > now() - interval '1 day')
      FROM (SELECT a.tenant_id, a.id AS artwork_id FROM public.artworks a JOIN public.tenants t ON t.id = a.tenant_id
              LEFT JOIN public.gallery_profiles p ON p.tenant_id = t.id
             WHERE a.slug = p_work AND a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')
               AND t.status NOT IN ('suspended','closed') AND NOT public.taken_down('artwork', a.id) AND NOT public.taken_down('gallery', p.id)
            UNION ALL
            SELECT g.tenant_id, NULL FROM public.listed_galleries g WHERE p_work IS NULL AND g.slug = p_gallery AND g.state = 'published') x
$$;

-- Reporting --------------------------------------------------------------------------------------------------------
-- What a report is about, from its public address: the content, who answers for it, and whether visitors can see it now.
CREATE FUNCTION content_record(p_type text, p_key text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT to_jsonb(x) || jsonb_build_object('public', x.public AND NOT public.taken_down(p_type, x.id)) FROM (SELECT CASE WHEN p_key ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN p_key::uuid END AS id) k CROSS JOIN LATERAL (
        SELECT p.id, p.tenant_id, NULL::uuid AS author_id, 'Post by ' || t.name AS title, p.body AS text, '/p/' || p.id AS url, p.status = 'live' AS public,
               ARRAY(SELECT m.storage_key FROM public.media m WHERE m.tenant_id = p.tenant_id AND m.subject_type = 'post' AND m.subject_id = p.id ORDER BY m.sort_order, m.id) AS images
          FROM public.posts p JOIN public.tenants t ON t.id = p.tenant_id WHERE p_type = 'post' AND p.id = k.id AND p.status <> 'draft'
        UNION ALL
        SELECT c.id, NULL, c.author_id, 'Comment by ' || c.author_name, c.body, '/p/' || c.post_id || '#c-' || c.id, c.deleted_at IS NULL, '{}'
          FROM public.comments c WHERE p_type = 'comment' AND c.id = k.id
        UNION ALL
        SELECT a.id, a.tenant_id, NULL, a.title || ' by ' || r.name, a.about, '/artwork/' || a.slug, a.status NOT IN ('draft','archived','returned'),
               ARRAY(SELECT m.storage_key FROM public.media m WHERE m.tenant_id = a.tenant_id AND m.subject_type = 'artwork' AND m.subject_id = a.id ORDER BY m.sort_order, m.id)
          FROM public.artworks a JOIN public.artists r ON r.id = a.artist_id WHERE p_type = 'artwork' AND (a.slug = p_key OR a.id = k.id) AND a.published_at IS NOT NULL
        UNION ALL
        SELECT s.id, s.tenant_id, NULL, s.title, s.statement, '/show/' || s.slug, s.cancelled_at IS NULL,
               ARRAY(SELECT m.storage_key FROM public.media m WHERE m.tenant_id = s.tenant_id AND m.subject_type = 'show' AND m.subject_id = s.id ORDER BY m.sort_order, m.id)
          FROM public.exhibitions s WHERE p_type = 'show' AND (s.slug = p_key OR s.id = k.id) AND s.published_at IS NOT NULL
        UNION ALL
        SELECT g.id, g.tenant_id, NULL, g.name, g.about, '/g/' || g.slug, g.state IN ('published','unclaimed') AND g.removed_at IS NULL, array_remove(ARRAY[g.cover_key, g.logo_key], NULL)
          FROM public.gallery_profiles g WHERE p_type = 'gallery' AND (g.slug = p_key OR g.id = k.id) AND (g.published_at IS NOT NULL OR g.state = 'unclaimed')) x
$$;

-- Joins the open case or opens one. A worse reason raises it and brings its deadline forward; nothing moves one back.
CREATE FUNCTION open_case(p_content jsonb, p_type text, p_source text, p_reason text, p_severity int, p_minutes int) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v public.moderation_cases; v_old int;
BEGIN
    SELECT severity INTO v_old FROM public.moderation_cases WHERE target_type = p_type AND target_id = (p_content->>'id')::uuid AND status = 'open';
    INSERT INTO public.moderation_cases AS c (target_type, target_id, tenant_id, author_id, source, reason, severity, due_at, snapshot)
    VALUES (p_type, (p_content->>'id')::uuid, (p_content->>'tenant_id')::uuid, (p_content->>'author_id')::uuid, p_source, p_reason, p_severity, now() + make_interval(mins => p_minutes), p_content)
    ON CONFLICT (target_type, target_id) WHERE status = 'open' DO UPDATE
       SET reason = CASE WHEN EXCLUDED.severity < c.severity THEN EXCLUDED.reason ELSE c.reason END,
           severity = least(c.severity, EXCLUDED.severity), due_at = least(c.due_at, EXCLUDED.due_at)
    RETURNING * INTO v;
    IF v.severity = 1 AND v_old IS DISTINCT FROM 1 THEN  -- a legal clock has started: tell the people who watch it now
        INSERT INTO public.outbox (event_id, type, aggregate_id, data) VALUES (gen_random_uuid(), 'moderation.urgent', v.id, '{}');
    END IF;
    RETURN v.id;
END $$;

CREATE FUNCTION report_content(p_type text, p_key text, p_reason text, p_note text, p_severity int, p_minutes int) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_content jsonb := public.content_record(p_type, p_key); v_case uuid;
BEGIN
    IF public.app_user() IS NULL OR v_content IS NULL OR NOT (v_content->>'public')::boolean THEN RETURN NULL; END IF;
    IF (SELECT count(*) FROM public.moderation_reports WHERE reporter_id = public.app_user() AND created_at > now() - interval '1 day') >= 20 THEN
        RAISE EXCEPTION 'too_many_reports' USING ERRCODE = 'check_violation';
    END IF;
    v_case := public.open_case(v_content, p_type, 'report', p_reason, p_severity, p_minutes);
    INSERT INTO public.moderation_reports (case_id, reporter_id, reason, note) VALUES (v_case, public.app_user(), p_reason, p_note) ON CONFLICT DO NOTHING;
    RETURN v_case;
END $$;

-- The automatic check found something: the person's own comment waits for someone to look at it.
CREATE FUNCTION hold_comment(p_id uuid, p_severity int, p_minutes int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_content jsonb := public.content_record('comment', p_id::text);
BEGIN
    IF (v_content->>'author_id')::uuid IS DISTINCT FROM public.app_user() THEN RAISE EXCEPTION 'not yours' USING ERRCODE = 'insufficient_privilege'; END IF;
    INSERT INTO public.content_limits (target_type, target_id, effect, title, case_id)
    VALUES ('comment', p_id, 'held', v_content->>'title', public.open_case(v_content, 'comment', 'screen', 'screen', p_severity, p_minutes));
END $$;

-- Who reported something, and how often they were right before.
CREATE FUNCTION case_reports(p_case uuid) RETURNS TABLE (name text, reason text, note text, at timestamptz, reports int, agreed int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT u.display_name, r.reason, r.note, r.created_at, h.reports, h.agreed
      FROM public.moderation_reports r JOIN public.users u ON u.id = r.reporter_id
     CROSS JOIN LATERAL (SELECT count(*)::int AS reports, count(*) FILTER (WHERE c.outcome IN ('remove','restrict','label') AND c.review IS DISTINCT FROM 'restored')::int AS agreed
                           FROM public.moderation_reports o JOIN public.moderation_cases c ON c.id = o.case_id WHERE o.reporter_id = r.reporter_id AND o.case_id <> r.case_id) h
     WHERE r.case_id = p_case ORDER BY r.created_at
$$;

-- Appeals ----------------------------------------------------------------------------------------------------------
-- The decision as its owner reads it: the author of a comment, or whoever publishes for the gallery.
CREATE FUNCTION my_case(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT jsonb_build_object('id', c.id, 'type', c.target_type, 'title', c.snapshot->>'title', 'text', c.snapshot->>'text', 'outcome', c.outcome, 'label', c.label, 'reason', c.reason, 'note', c.note,
               'decided_at', c.decided_at, 'appealed_at', c.appealed_at, 'appeal', c.appeal_text, 'review', c.review, 'review_note', c.review_note,
               'may_appeal', c.status = 'actioned' AND c.decided_at > now() - interval '30 days')
      FROM public.moderation_cases c
     WHERE c.id = p_id AND c.outcome IN ('remove','restrict','label') AND c.notify
       AND (c.author_id = public.app_user() OR EXISTS (
            SELECT 1 FROM public.memberships m JOIN public.member_roles mr ON mr.membership_id = m.id JOIN public.role_permissions rp ON rp.role_id = mr.role_id
             WHERE m.tenant_id = c.tenant_id AND m.user_id = public.app_user() AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now())
               AND rp.permission_key = 'marketing.post.publish' AND rp.mode = 'allow'))
$$;

CREATE FUNCTION appeal_case(p_id uuid, p_text text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF public.my_case(p_id) IS NULL THEN RETURN NULL; END IF;
    UPDATE public.moderation_cases SET status = 'appealed', appeal_text = p_text, appealed_by = public.app_user(), appealed_at = now(), due_at = now() + interval '7 days', escalated_at = NULL
     WHERE id = p_id AND status = 'actioned' AND decided_at > now() - interval '30 days';
    RETURN FOUND;
END $$;

-- Every minute: warn before a deadline passes, once, and close what can no longer be appealed.
CREATE FUNCTION tend_moderation() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    WITH late AS (
        UPDATE public.moderation_cases SET escalated_at = now()
         WHERE status IN ('open','appealed') AND escalated_at IS NULL AND due_at < now() + CASE severity WHEN 1 THEN interval '45 minutes' ELSE interval '1 day' END RETURNING id)
    INSERT INTO public.outbox (event_id, type, aggregate_id, data) SELECT gen_random_uuid(), 'moderation.urgent', id, '{}' FROM late;
    UPDATE public.moderation_cases SET status = 'closed' WHERE status = 'actioned' AND decided_at < now() - interval '30 days';
$$;

-- What the emails say. No gallery is set when they are sent about a person's comment, so these read across the walls.
CREATE FUNCTION case_mail(p_id uuid) RETURNS TABLE (case_id uuid, title text, type text, severity int, due_at timestamptz, status text, outcome text, label text, reason text, note text, review text, review_note text, author_email text, team text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT c.id, c.snapshot->>'title', c.target_type, c.severity, c.due_at, c.status, c.outcome, c.label, c.reason, c.note, c.review, c.review_note,
           (SELECT u.email FROM public.users u WHERE u.id = c.author_id AND u.deleted_at IS NULL),
           ARRAY(SELECT DISTINCT u.email FROM public.platform_staff s JOIN public.users u ON u.id = s.user_id WHERE s.role IN ('TNS','PSA') AND s.revoked_at IS NULL AND u.email IS NOT NULL)
      FROM public.moderation_cases c WHERE c.id = p_id
$$;
CREATE FUNCTION report_mail(p_id uuid) RETURNS TABLE (email text, title text, outcome text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT u.email, c.snapshot->>'title', c.outcome FROM public.moderation_reports r JOIN public.moderation_cases c ON c.id = r.case_id JOIN public.users u ON u.id = r.reporter_id
     WHERE r.id = p_id AND u.deleted_at IS NULL AND u.email IS NOT NULL
$$;

REVOKE ALL ON FUNCTION taken_down(text, uuid), content_record(text, text), open_case(jsonb, text, text, text, int, int), report_content(text, text, text, text, int, int), hold_comment(uuid, int, int),
    case_reports(uuid), my_case(uuid), appeal_case(uuid, text), tend_moderation(), case_mail(uuid), report_mail(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION report_content(text, text, text, text, int, int), hold_comment(uuid, int, int), my_case(uuid), appeal_case(uuid, text), tend_moderation(), case_mail(uuid), report_mail(uuid) TO app;
GRANT EXECUTE ON FUNCTION content_record(text, text), case_reports(uuid) TO app_platform;
