-- Security and audit log (S-SET-06), data export (S-SET-07; bible §6.8, §33).
CREATE INDEX audit_log_at_ix ON audit_log (tenant_id, at DESC, id DESC);

-- A browser and system, without versions, so an update does not look like a new device.
CREATE FUNCTION device_name(ua text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN coalesce(ua, '') !~ 'Mozilla' THEN 'Unknown device' ELSE
        CASE WHEN ua ~ 'Edg' THEN 'Edge' WHEN ua ~ 'OPR/' THEN 'Opera' WHEN ua ~ 'SamsungBrowser' THEN 'Samsung Internet'
             WHEN ua ~ 'Firefox|FxiOS' THEN 'Firefox' WHEN ua ~ 'Chrome|CriOS' THEN 'Chrome' WHEN ua ~ 'Safari' THEN 'Safari' ELSE 'A browser' END
        || ' on ' ||
        CASE WHEN ua ~ 'iPhone' THEN 'iPhone' WHEN ua ~ 'iPad' THEN 'iPad' WHEN ua ~ 'Android' THEN 'Android' WHEN ua ~ 'Windows' THEN 'Windows'
             WHEN ua ~ 'CrOS' THEN 'ChromeOS' WHEN ua ~ 'Mac OS X' THEN 'Mac' WHEN ua ~ 'Linux' THEN 'Linux' ELSE 'an unknown system' END
    END
$$;

-- supabase: every sign-in goes into the log of each gallery the person works in; a device not seen before alerts the owners.
-- shortcut: no IP address: Supabase sees the web server's, not the visitor's.
CREATE FUNCTION note_sign_in() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE m record; v_device text := public.device_name(NEW.user_agent); v_new boolean;
BEGIN
    FOR m IN SELECT tenant_id FROM public.memberships WHERE user_id = NEW.user_id AND status = 'active' AND (expires_at IS NULL OR expires_at > now()) LOOP
        SELECT count(*) > 0 AND NOT coalesce(bool_or(diff->>'device' = v_device), false) INTO v_new
          FROM public.audit_log WHERE tenant_id = m.tenant_id AND actor_id = NEW.user_id AND action = 'session.start';
        INSERT INTO public.audit_log (id, tenant_id, actor_id, action, entity, entity_id, diff)
        VALUES (gen_random_uuid(), m.tenant_id, NEW.user_id, 'session.start', 'session', NEW.id, jsonb_build_object('device', v_device, 'new_device', v_new));
        IF v_new THEN
            INSERT INTO public.outbox (event_id, tenant_id, type, aggregate_id, data) VALUES (gen_random_uuid(), m.tenant_id, 'session.new_device', NEW.id, '{}');
        END IF;
    END LOOP;
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN -- the log must never keep people out
    RAISE WARNING 'note_sign_in: %', SQLERRM;
    RETURN NULL;
END $$;
CREATE TRIGGER session_started AFTER INSERT ON auth.sessions FOR EACH ROW EXECUTE FUNCTION public.note_sign_in();

-- The API asks this at the start of every transaction, so ending a session works at once, not when its token runs out.
CREATE FUNCTION session_live(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id = p_id AND (s.not_after IS NULL OR s.not_after > now()))
$$;

-- One's own sessions, and those of people in the current gallery (the API shows these only to who manages access).
CREATE FUNCTION visible_sessions() RETURNS TABLE (id uuid, user_id uuid, device text, created_at timestamptz, last_seen timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT s.id, s.user_id, public.device_name(s.user_agent), s.created_at, greatest(s.created_at, s.refreshed_at AT TIME ZONE 'UTC')
      FROM auth.sessions s
     WHERE (s.not_after IS NULL OR s.not_after > now())
       -- Supabase opens a password session at sign-up that nobody is given; nobody here signs in with a password.
       AND NOT EXISTS (SELECT 1 FROM auth.mfa_amr_claims c WHERE c.session_id = s.id AND c.authentication_method = 'password')
       AND (s.user_id = public.app_user()
            OR EXISTS (SELECT 1 FROM public.memberships m WHERE m.user_id = s.user_id AND m.tenant_id = public.app_tenant() AND m.status <> 'ended'))
$$;
CREATE FUNCTION end_session(p_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    DELETE FROM auth.sessions s USING public.visible_sessions() v WHERE v.id = s.id AND s.id = p_id;
    RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION note_sign_in(), session_live(uuid), visible_sessions(), end_session(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION session_live(uuid), visible_sessions(), end_session(uuid) TO app;

-- Permission to download one export for a day. The file is made when it is downloaded, so no copy is kept.
CREATE TABLE exports (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    kind text NOT NULL CHECK (kind IN ('full','inventory','contacts')),
    requested_by uuid NOT NULL REFERENCES users,
    approval_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
    downloads int NOT NULL DEFAULT 0,
    downloaded_at timestamptz,
    row_counts jsonb,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, approval_id) REFERENCES approvals (tenant_id, id),
    CHECK (expires_at <= created_at + interval '7 days')
);
ALTER TABLE exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE exports FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON exports USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
GRANT SELECT, INSERT ON exports TO app;
GRANT UPDATE (downloads, downloaded_at, row_counts) ON exports TO app;
