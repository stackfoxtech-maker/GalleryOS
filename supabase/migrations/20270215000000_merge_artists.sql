-- S-ART-01 "merge suggestions": the same artist entered twice becomes one.
-- The row that goes away is deleted, so nothing has to look past it. The API's own login cannot delete one; merge_artists runs as its owner.
CREATE FUNCTION guard_artist_delete() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF OLD.import_id IS NULL AND current_user <> 'postgres' THEN
        RAISE EXCEPTION 'only_imports_are_undone' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
END $$;
DROP TRIGGER artists_delete ON artists;
CREATE TRIGGER artists_delete BEFORE DELETE ON artists FOR EACH ROW EXECUTE FUNCTION guard_artist_delete();

-- Artists of this gallery whose names are written or sound alike. Different birth years are different people.
CREATE FUNCTION alike_artists() RETURNS TABLE (id uuid, name text, birth_year int, other_id uuid, other_name text, other_birth_year int) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT a.id, a.name, a.birth_year, b.id, b.name, b.birth_year FROM public.artists a JOIN public.artists b
        ON b.id > a.id AND (a.birth_year IS NULL OR b.birth_year IS NULL OR a.birth_year = b.birth_year)
       AND (lower(a.name) = lower(b.name) OR extensions.similarity(lower(a.name), lower(b.name)) >= 0.6 OR regexp_replace(lower(a.name), '[^[:alnum:]]', '', 'g') = regexp_replace(lower(b.name), '[^[:alnum:]]', '', 'g'))
     WHERE a.tenant_id = public.app_tenant() AND b.tenant_id = public.app_tenant()
     ORDER BY extensions.similarity(lower(a.name), lower(b.name)) DESC, a.id, b.id LIMIT 10 $$;

-- Everything of p_other goes to p_keep; empty facts of p_keep are filled in. Signed agreements, payouts and bank accounts
-- name the person they were made with and never change, so the row that has them is the one to keep.
CREATE FUNCTION merge_artists(p_keep uuid, p_other uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE k public.artists; o public.artists; papers uuid[];
BEGIN
    PERFORM 1 FROM public.artists WHERE id IN (p_keep, p_other) AND tenant_id = public.app_tenant() ORDER BY id FOR UPDATE;
    SELECT * INTO k FROM public.artists WHERE id = p_keep AND tenant_id = public.app_tenant();
    SELECT * INTO o FROM public.artists WHERE id = p_other AND tenant_id = public.app_tenant();
    IF k.id IS NULL OR o.id IS NULL OR k.id = o.id THEN RETURN 'not_found'; END IF;
    papers := ARRAY(SELECT artist_id FROM public.consignments WHERE artist_id IN (k.id, o.id) AND status <> 'draft' UNION SELECT artist_id FROM public.payouts WHERE artist_id IN (k.id, o.id)
                    UNION SELECT artist_id FROM public.payout_accounts WHERE artist_id IN (k.id, o.id));
    IF o.id = ANY (papers) THEN RETURN CASE WHEN k.id = ANY (papers) THEN 'both_have_papers' ELSE 'has_papers' END; END IF;

    UPDATE public.artworks SET artist_id = k.id, version = version + 1, updated_at = now() WHERE artist_id = o.id;
    UPDATE public.consignments SET artist_id = k.id WHERE artist_id = o.id;
    UPDATE public.artist_entries SET artist_id = k.id WHERE artist_id = o.id;
    UPDATE public.record_files SET artist_id = k.id WHERE artist_id = o.id;
    UPDATE public.media SET subject_id = k.id, sort_order = sort_order + (SELECT coalesce(max(sort_order) + 1, 0) FROM public.media WHERE subject_type = 'artist' AND subject_id = k.id)
     WHERE subject_type = 'artist' AND subject_id = o.id;
    UPDATE public.media_links SET subject_id = k.id WHERE subject_type = 'artist' AND subject_id = o.id;
    -- Printed codes go on working. There can be one link for each use, so a second one gets a name of its own.
    UPDATE public.short_links s SET placement = left(coalesce(s.placement, 'merged'), 31) || ' ' || s.code
     WHERE s.target_type = 'artist' AND s.target_id = o.id AND EXISTS (SELECT 1 FROM public.short_links x WHERE x.target_type = 'artist' AND x.target_id = k.id
           AND x.tenant_id = s.tenant_id AND x.channel IS NOT DISTINCT FROM s.channel AND x.placement IS NOT DISTINCT FROM s.placement);
    UPDATE public.short_links SET target_id = k.id WHERE target_type = 'artist' AND target_id = o.id;

    UPDATE public.artists SET birth_year = coalesce(k.birth_year, CASE WHEN k.death_year IS NULL OR o.birth_year <= k.death_year THEN o.birth_year END),
           death_year = coalesce(k.death_year, CASE WHEN coalesce(k.birth_year, o.birth_year) IS NULL OR o.death_year >= coalesce(k.birth_year, o.birth_year) THEN o.death_year END),
           bio = coalesce(k.bio, o.bio), city = coalesce(k.city, o.city), website = coalesce(k.website, o.website), instagram = coalesce(k.instagram, o.instagram),
           artist_share_bps = coalesce(k.artist_share_bps, o.artist_share_bps), contact_id = coalesce(k.contact_id, o.contact_id), estate = CASE WHEN k.contact_id IS NULL THEN o.estate ELSE k.estate END,
           art_treasure = k.art_treasure OR o.art_treasure, notes = nullif(concat_ws(E'\n', k.notes, o.notes), ''),
           also_known = left(nullif(concat_ws(', ', k.also_known, CASE WHEN lower(o.name) <> lower(k.name) THEN o.name END, o.also_known), ''), 300)
     WHERE id = k.id;
    DELETE FROM public.artists WHERE id = o.id;
    -- People who follow a page that shows nobody any more follow the one that is left.
    IF NOT EXISTS (SELECT 1 FROM public.artists WHERE identity_id = o.identity_id) THEN
        INSERT INTO public.follows (follower_id, target_type, target_id, muted, created_at) SELECT follower_id, 'artist', k.identity_id, muted, created_at FROM public.follows
         WHERE target_type = 'artist' AND target_id = o.identity_id ON CONFLICT DO NOTHING;
        DELETE FROM public.follows WHERE target_type = 'artist' AND target_id = o.identity_id;
    END IF;
    RETURN 'merged';
END $$;
REVOKE ALL ON FUNCTION guard_artist_delete(), alike_artists(), merge_artists(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION alike_artists(), merge_artists(uuid, uuid) TO app;
