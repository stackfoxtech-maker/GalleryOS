-- S-PUB-21: the age check and the consents someone gives when they sign up.
-- Only the answer is kept, not a date of birth. Empty: not asked yet, and the API lets them do nothing until they answer.
ALTER TABLE users ADD COLUMN adult boolean;
-- Only the functions change a person's row.
REVOKE INSERT, UPDATE, DELETE ON users FROM app;

-- What a person agreed to with Gallery OS itself has no gallery.
CREATE INDEX consents_own_ix ON consents (subject_user_id, purpose, at) WHERE tenant_id IS NULL;

CREATE FUNCTION is_adult(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT adult FROM public.users WHERE id = p_user
$$;

-- Whether they let us remember which posts they have seen.
CREATE FUNCTION feed_history() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT coalesce((SELECT action = 'granted' FROM public.consents
                      WHERE tenant_id IS NULL AND subject_user_id = public.app_user() AND purpose = 'feed_history' ORDER BY at DESC, id DESC LIMIT 1), false)
$$;
CREATE FUNCTION set_feed_history(p_on boolean, p_version text, p_source text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM 1 FROM public.users WHERE id = public.app_user() AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND OR public.feed_history() = p_on THEN RETURN; END IF;
    INSERT INTO public.consents (id, subject_user_id, purpose, action, notice_version, source, at)
    VALUES (gen_random_uuid(), public.app_user(), 'feed_history', CASE WHEN p_on THEN 'granted' ELSE 'withdrawn' END, p_version, p_source, clock_timestamp());
    IF NOT p_on THEN DELETE FROM public.post_seen WHERE user_id = public.app_user(); END IF;
END $$;

-- The first answer stands: someone who said they are under 18 cannot try again. Their account goes after a day.
CREATE FUNCTION finish_sign_up(p_adult boolean, p_feed_history boolean, p_version text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE public.users SET adult = p_adult WHERE id = public.app_user() AND adult IS NULL AND deleted_at IS NULL;
    IF FOUND AND p_adult THEN
        INSERT INTO public.consents (id, subject_user_id, purpose, action, notice_version, source)
        VALUES (gen_random_uuid(), public.app_user(), 'account', 'granted', p_version, 'sign_up');
        PERFORM public.set_feed_history(p_feed_history, p_version, 'sign_up');
    ELSIF FOUND THEN
        INSERT INTO public.account_deletions (user_id, due_at) VALUES (public.app_user(), now() + interval '1 day')
        ON CONFLICT (user_id) DO UPDATE SET due_at = least(account_deletions.due_at, EXCLUDED.due_at);
    END IF;
    RETURN public.is_adult(public.app_user());
END $$;

-- As before, for those who allow it. A post's views are the people it was new to, so it counts only what may be remembered.
CREATE OR REPLACE FUNCTION posts_shown(p_posts uuid[]) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    WITH shown AS (SELECT p.id FROM public.listed_posts p WHERE p.id = ANY (p_posts) AND public.app_user() IS NOT NULL AND public.feed_history() ORDER BY p.id),
    first AS (INSERT INTO public.post_seen (user_id, post_id) SELECT public.app_user(), id FROM shown ON CONFLICT DO NOTHING RETURNING post_id)
    UPDATE public.posts SET impressions = impressions + 1 WHERE id IN (SELECT post_id FROM first);
$$;

REVOKE ALL ON FUNCTION is_adult(uuid), feed_history(), set_feed_history(boolean, text, text), finish_sign_up(boolean, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION is_adult(uuid), feed_history(), set_feed_history(boolean, text, text), finish_sign_up(boolean, boolean, text) TO app;
