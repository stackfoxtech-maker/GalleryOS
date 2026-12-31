-- FED-008: a gallery can switch the automatic posts off. SOC-010, LST-022: links per place, and what a visitor opens knows which one.
ALTER TABLE tenants ADD COLUMN auto_posts boolean NOT NULL DEFAULT true;

-- As before, for galleries that want it.
CREATE OR REPLACE FUNCTION announce_work() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_post uuid;
BEGIN
    IF NOT (SELECT t.auto_posts FROM public.tenants t WHERE t.id = NEW.tenant_id)
       OR EXISTS (SELECT 1 FROM public.post_works w JOIN public.posts p ON p.id = w.post_id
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

CREATE OR REPLACE FUNCTION announce_show() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.ends_on >= public.today_in(NEW.venue_timezone) AND (SELECT t.auto_posts FROM public.tenants t WHERE t.id = NEW.tenant_id) THEN
        INSERT INTO public.posts (id, tenant_id, type, show_id, status, system_key, publish_at)
        VALUES (gen_random_uuid(), NEW.tenant_id, 'show_announcement', NEW.id, 'live', 'show:' || NEW.id, now()) ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION tend_feed() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    INSERT INTO public.posts (id, tenant_id, type, show_id, status, system_key, publish_at)
    SELECT gen_random_uuid(), s.tenant_id, 'opening_tonight', s.id, 'live', 'opening:' || s.id, now()
      FROM public.listed_shows s JOIN public.tenants t ON t.id = s.tenant_id AND t.auto_posts
     WHERE s.opening_at BETWEEN now() AND now() + interval '12 hours' AND s.opens_today
    ON CONFLICT DO NOTHING;
    DELETE FROM public.post_seen WHERE seen_at < now() - interval '14 days';
    DELETE FROM public.feed_orders WHERE opened_at < now() - interval '1 day';
$$;

-- As before, with where the link was put.
DROP FUNCTION open_short_link(text, text, boolean);
CREATE FUNCTION open_short_link(p_code text, p_source text, p_is_bot boolean)
RETURNS TABLE (tenant_id uuid, gallery_name text, target_type text, target_id uuid, channel text, placement text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
    WITH link AS (
        SELECT s.code, s.tenant_id, t.name, s.target_type, s.target_id, s.channel, s.placement
        FROM public.short_links s JOIN public.tenants t ON t.id = s.tenant_id
        WHERE s.code = p_code AND t.status NOT IN ('suspended','closed')
    ), scan AS (
        INSERT INTO public.link_events (tenant_id, code, source, is_bot)
        SELECT l.tenant_id, l.code, p_source, p_is_bot FROM link l
    )
    SELECT l.tenant_id, l.name, l.target_type, l.target_id, l.channel, l.placement FROM link l
$$;
REVOKE ALL ON FUNCTION open_short_link(text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION open_short_link(text, text, boolean) TO app;
