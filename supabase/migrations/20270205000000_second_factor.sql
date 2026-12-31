-- PLT-009 second factor (bible §6.2 "sign-in rule", §33.1). Supabase Auth keeps the factors and checks the codes; here we decide who needs one.
ALTER TABLE roles ADD COLUMN second_factor boolean NOT NULL DEFAULT false; -- required, not only advised
UPDATE roles SET second_factor = true WHERE tenant_id IS NULL AND code IN ('OWN','DIR','FIN','CA','HR');

-- supabase: one's own, and for who manages access, of people in the current gallery. Anyone else reads as false.
CREATE FUNCTION has_second_factor(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p_user AND f.status = 'verified')
       AND (p_user = public.app_user() OR EXISTS (SELECT 1 FROM public.memberships m WHERE m.user_id = p_user AND m.tenant_id = public.app_tenant()))
$$;

-- A session that typed only the emailed code is not signed in yet when its person has a second factor.
CREATE OR REPLACE FUNCTION session_live(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id = p_id AND (s.not_after IS NULL OR s.not_after > now())
                      AND (coalesce(s.aal, 'aal1') <> 'aal1' OR NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = s.user_id AND f.status = 'verified')))
$$;
CREATE OR REPLACE FUNCTION visible_sessions() RETURNS TABLE (id uuid, user_id uuid, device text, created_at timestamptz, last_seen timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT s.id, s.user_id, public.device_name(s.user_agent), s.created_at, greatest(s.created_at, s.refreshed_at AT TIME ZONE 'UTC')
      FROM auth.sessions s
     WHERE public.session_live(s.id)
       -- Supabase opens a password session at sign-up that nobody is given; nobody here signs in with a password.
       AND NOT EXISTS (SELECT 1 FROM auth.mfa_amr_claims c WHERE c.session_id = s.id AND c.authentication_method = 'password')
       AND (s.user_id = public.app_user()
            OR EXISTS (SELECT 1 FROM public.memberships m WHERE m.user_id = s.user_id AND m.tenant_id = public.app_tenant() AND m.status <> 'ended'))
$$;

-- As before, but a role that needs a second factor gives nothing until its person has one, and neither does support.
CREATE OR REPLACE VIEW acting_grants WITH (security_invoker = true) AS
SELECT rp.permission_key, rp.mode, rp.scope
  FROM memberships m JOIN member_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id JOIN role_permissions rp ON rp.role_id = mr.role_id
 WHERE m.user_id = app_user() AND m.tenant_id = app_tenant() AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now())
   AND (NOT r.second_factor OR (SELECT has_second_factor(app_user())))
UNION ALL
SELECT x.permission_key, 'allow', 'all' FROM support_session(app_user(), app_tenant()) s JOIN support_scopes x ON x.scope = ANY (s.scopes) WHERE (SELECT has_second_factor(app_user()));

-- True when the acting person has to set one up before they can work in the current gallery.
CREATE FUNCTION second_factor_due() RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT NOT public.has_second_factor(public.app_user())
       AND (EXISTS (SELECT 1 FROM public.memberships m JOIN public.member_roles mr ON mr.membership_id = m.id JOIN public.roles r ON r.id = mr.role_id
                     WHERE m.user_id = public.app_user() AND m.tenant_id = public.app_tenant() AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now()) AND r.second_factor)
            OR EXISTS (SELECT 1 FROM public.support_session(public.app_user(), public.app_tenant())))
$$;

-- supabase: adding and removing one goes into the log of each gallery the person works in, and to their email.
CREATE FUNCTION note_second_factor() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_on boolean := TG_OP = 'UPDATE'; f auth.mfa_factors := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
    INSERT INTO public.audit_log (id, tenant_id, actor_id, action, entity, entity_id, diff)
    SELECT gen_random_uuid(), m.tenant_id, f.user_id, CASE WHEN v_on THEN 'session.factor_add' ELSE 'session.factor_remove' END, 'session', f.id, '{}'
      FROM public.memberships m WHERE m.user_id = f.user_id AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now());
    INSERT INTO public.outbox (event_id, tenant_id, type, aggregate_id, data)
    SELECT gen_random_uuid(), NULL, CASE WHEN v_on THEN 'account.factor_added' ELSE 'account.factor_removed' END, f.user_id, '{}' FROM public.users u WHERE u.id = f.user_id AND u.email IS NOT NULL;
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN -- the log must never keep people out
    RAISE WARNING 'note_second_factor: %', SQLERRM;
    RETURN NULL;
END $$;
CREATE TRIGGER second_factor_added AFTER UPDATE ON auth.mfa_factors FOR EACH ROW WHEN (NEW.status = 'verified' AND OLD.status <> 'verified') EXECUTE FUNCTION public.note_second_factor();
CREATE TRIGGER second_factor_removed AFTER DELETE ON auth.mfa_factors FOR EACH ROW WHEN (OLD.status = 'verified') EXECUTE FUNCTION public.note_second_factor();

-- For a platform admin, when someone lost every device: they are signed out everywhere and set up a new one.
CREATE FUNCTION reset_second_factor(p_user uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    DELETE FROM auth.mfa_factors WHERE user_id = p_user AND status = 'verified';
    IF NOT FOUND THEN RETURN false; END IF;
    DELETE FROM auth.sessions WHERE user_id = p_user;
    RETURN true;
END $$;

-- As before, and the factors go too: without an email address there is nobody to tell.
CREATE OR REPLACE FUNCTION erase_account(p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.start_erasure(id) FROM public.contacts WHERE user_id = p_user AND erased_at IS NULL;
    DELETE FROM public.saves WHERE user_id = p_user;
    DELETE FROM public.boards WHERE user_id = p_user;
    DELETE FROM public.reactions WHERE user_id = p_user;
    DELETE FROM public.follows WHERE follower_id = p_user;
    DELETE FROM public.post_seen WHERE user_id = p_user;
    DELETE FROM public.feed_orders WHERE user_id = p_user;
    DELETE FROM public.mail_settings WHERE user_id = p_user;
    DELETE FROM public.saved_views WHERE user_id = p_user;
    UPDATE public.comments SET body = NULL, deleted_at = coalesce(deleted_at, now()), author_name = 'Deleted' WHERE author_id = p_user;
    UPDATE public.listing_claims SET claimant_email = NULL WHERE claimant_id = p_user;
    UPDATE public.users SET email = NULL, phone = NULL, handle = NULL, deleted_at = now(),
           display_name = CASE WHEN EXISTS (SELECT 1 FROM public.memberships WHERE user_id = p_user) OR EXISTS (SELECT 1 FROM public.platform_staff WHERE user_id = p_user) THEN display_name ELSE 'Deleted person' END
     WHERE id = p_user;
    -- supabase: the sign-in itself. The row stays, because public.users points to it; the same address can make a new account.
    DELETE FROM auth.sessions WHERE user_id = p_user;
    DELETE FROM auth.mfa_factors WHERE user_id = p_user;
    DELETE FROM auth.identities WHERE user_id = p_user;
    DELETE FROM auth.one_time_tokens WHERE user_id = p_user;
    UPDATE auth.users SET email = NULL, phone = NULL, raw_user_meta_data = '{}', encrypted_password = NULL, deleted_at = now() WHERE id = p_user;
    UPDATE public.account_deletions SET done_at = now() WHERE user_id = p_user;
END $$;

REVOKE ALL ON FUNCTION has_second_factor(uuid), second_factor_due(), note_second_factor(), reset_second_factor(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION has_second_factor(uuid), second_factor_due() TO app, app_platform;
GRANT EXECUTE ON FUNCTION reset_second_factor(uuid) TO app_platform;
