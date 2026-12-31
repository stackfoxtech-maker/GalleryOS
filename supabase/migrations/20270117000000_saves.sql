-- What a collector keeps (bible §14, S-ACC-02). Nobody else reads it, galleries included; a board is open to others only through its link.
CREATE TABLE boards (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    share_token text UNIQUE CHECK (length(share_token) = 32),
    share_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, id),
    CHECK ((share_token IS NULL) = (share_until IS NULL))
);

CREATE TABLE saves (
    user_id uuid NOT NULL REFERENCES users,
    artwork_id uuid NOT NULL REFERENCES artworks,
    board_id uuid,
    note text CHECK (length(note) BETWEEN 1 AND 500),
    was_sold boolean NOT NULL,                            -- when it was saved, to tell what was sold since
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, artwork_id),
    FOREIGN KEY (user_id, board_id) REFERENCES boards (user_id, id) ON DELETE SET NULL (board_id)
);
CREATE INDEX saves_artwork_ix ON saves (artwork_id, created_at);
CREATE INDEX saves_board_ix ON saves (user_id, board_id);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['boards','saves'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY own ON %I TO app USING (user_id = app_user()) WITH CHECK (user_id = app_user())', t);
    END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE (name, share_token, share_until), DELETE ON boards TO app;
GRANT SELECT, INSERT, UPDATE (board_id, note), DELETE ON saves TO app;

-- The works of a board, for whoever has its link. Notes stay private.
CREATE FUNCTION shared_board(p_token text) RETURNS TABLE (name text, share_until timestamptz, works uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT b.name, b.share_until, ARRAY(SELECT s.artwork_id FROM public.saves s WHERE s.user_id = b.user_id AND s.board_id = b.id ORDER BY s.created_at DESC, s.artwork_id)
      FROM public.boards b WHERE b.share_token = p_token AND b.share_until > now()
$$;
REVOKE ALL ON FUNCTION shared_board(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION shared_board(text) TO app;

-- A post can be saved too.
ALTER TABLE reactions DROP CONSTRAINT reactions_kind_check, ADD CONSTRAINT reactions_kind_check CHECK (kind IN ('like','save','hide'));
CREATE INDEX reactions_saves_ix ON reactions (target_id) WHERE kind = 'save';

-- As before, except that `heat` (H7 Trending) counts saves, an enquiry for three.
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
                      WHERE tenant_id = a.tenant_id AND subject_type = 'artwork' AND subject_id = a.id AND kind = 'image' ORDER BY sort_order, id LIMIT 1) m ON true
 WHERE a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')
   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'artwork' AND l.target_id = a.id AND l.effect IN ('removed','restricted'));

-- As before, with how many people saved the post: for ranking (§12.4), never sent out.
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
           AND NOT EXISTS (SELECT 1 FROM content_limits h WHERE h.target_type = 'comment' AND h.target_id = c.id AND h.effect IS NOT NULL)) AS comment_count,
       (SELECT count(*)::int FROM reactions r WHERE r.target_type = 'post' AND r.target_id = p.id AND r.kind = 'save') AS save_count
  FROM posts p JOIN listed_galleries g ON g.tenant_id = p.tenant_id LEFT JOIN listed_shows s ON s.id = p.show_id
  LEFT JOIN content_limits l ON l.target_type = 'post' AND l.target_id = p.id
 WHERE p.status = 'live' AND p.publish_at <= now() AND l.effect IS DISTINCT FROM 'removed'
   AND (s.id IS NOT NULL OR (p.system_key IS NULL AND p.body IS NOT NULL)
        OR EXISTS (SELECT 1 FROM listed_post_works w WHERE w.post_id = p.id)
        OR EXISTS (SELECT 1 FROM media m WHERE m.tenant_id = p.tenant_id AND m.subject_type = 'post' AND m.subject_id = p.id));
