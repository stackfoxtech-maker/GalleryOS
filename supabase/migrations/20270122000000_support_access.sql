-- S-ADM-08, §6.9: support asks for a scope and a time, an owner approves, and what the agent then opens is logged.
ALTER TABLE support_grants
    DROP COLUMN scope, -- never used before this
    ADD COLUMN scopes text[] NOT NULL CHECK (cardinality(scopes) > 0),
    ADD COLUMN ticket text NOT NULL CHECK (length(ticket) BETWEEN 1 AND 100),
    ADD COLUMN reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
    ADD COLUMN minutes int NOT NULL CHECK (minutes BETWEEN 15 AND 1440),
    ADD COLUMN requested_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN emergency boolean NOT NULL DEFAULT false, -- a security incident: a second member of staff approves instead
    ADD COLUMN confirmed_by uuid REFERENCES users (id),
    ADD COLUMN opened_at timestamptz,
    ADD COLUMN ended_by uuid REFERENCES users (id),
    ALTER COLUMN approved_by DROP NOT NULL,
    ALTER COLUMN starts_at DROP NOT NULL,
    ALTER COLUMN ends_at DROP NOT NULL,
    ADD CHECK ((starts_at IS NULL) = (ends_at IS NULL)),
    ADD CHECK (ends_at = starts_at + make_interval(mins => minutes)),
    ADD CHECK (CASE WHEN starts_at IS NULL THEN approved_by IS NULL AND confirmed_by IS NULL
                    WHEN emergency THEN approved_by IS NULL AND confirmed_by IS NOT NULL
                    ELSE approved_by IS NOT NULL AND confirmed_by IS NULL END),
    ADD CHECK (approved_by <> agent_user_id AND confirmed_by <> agent_user_id),
    ADD CHECK (opened_at IS NULL OR starts_at IS NOT NULL),
    ADD CHECK ((revoked_at IS NULL) = (ended_by IS NULL)),
    ADD UNIQUE (tenant_id, id);
CREATE UNIQUE INDEX support_grants_one_request ON support_grants (tenant_id, agent_user_id) WHERE starts_at IS NULL AND revoked_at IS NULL;
CREATE INDEX support_grants_live_ix ON support_grants (agent_user_id, tenant_id, ends_at) WHERE revoked_at IS NULL;

-- What each scope lets the agent see. Keys to change something only open the page here: these sessions cannot write.
-- Left out on purpose: tax ids, cost prices, exports, the audit log and anything of HR.
CREATE TABLE support_scopes (
    scope text NOT NULL,
    permission_key text NOT NULL REFERENCES permissions (key),
    PRIMARY KEY (scope, permission_key)
);
INSERT INTO support_scopes (scope, permission_key) VALUES
    ('inventory', 'inventory.work.read'), ('inventory', 'inventory.price.read'), ('inventory', 'inventory.import.run'),
    ('people', 'crm.contact.read'), ('people', 'sales.hold.write'),
    ('sales', 'sales.invoice.draft'), ('sales', 'finance.payment.record'), ('sales', 'finance.report.read'), ('sales', 'finance.tax.configure'),
    ('consignments', 'consignment.agreement.read'), ('consignments', 'consignment.challan.read'), ('consignments', 'finance.payout.prepare'),
    ('publicity', 'presence.profile.write'), ('publicity', 'marketing.post.publish'), ('publicity', 'catalogue.publication.write'),
    ('settings', 'settings.org.write'), ('settings', 'settings.access.manage'), ('settings', 'settings.integration.manage');

-- Each request made during support, against both identities: the agent, and the person who let them in.
CREATE TABLE support_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants,
    grant_id uuid NOT NULL,
    agent_user_id uuid NOT NULL REFERENCES users (id),
    authorised_by uuid NOT NULL REFERENCES users (id),
    method text NOT NULL,
    path text NOT NULL CHECK (length(path) <= 500), -- without the query: it can hold what someone searched for
    at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, grant_id) REFERENCES support_grants (tenant_id, id)
);
CREATE INDEX support_requests_grant_ix ON support_requests (tenant_id, grant_id, at DESC);
CREATE TRIGGER support_requests_append BEFORE UPDATE OR DELETE ON support_requests FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE FUNCTION guard_support_grant() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    gallery boolean := pg_has_role(current_user, 'app', 'USAGE');
    changed jsonb;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.starts_at IS NOT NULL OR NEW.revoked_at IS NOT NULL OR EXISTS (SELECT 1 FROM unnest(NEW.scopes) s WHERE s NOT IN (SELECT x.scope FROM support_scopes x)) THEN
            RAISE EXCEPTION 'support_request' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;
    changed := to_jsonb(NEW) - ARRAY['approved_by','confirmed_by','starts_at','ends_at','opened_at','revoked_at','ended_by'];
    IF OLD.revoked_at IS NOT NULL OR changed <> to_jsonb(OLD) - ARRAY['approved_by','confirmed_by','starts_at','ends_at','opened_at','revoked_at','ended_by']
       OR (OLD.starts_at IS NOT NULL AND (NEW.starts_at, NEW.ends_at, NEW.approved_by, NEW.confirmed_by) IS DISTINCT FROM (OLD.starts_at, OLD.ends_at, OLD.approved_by, OLD.confirmed_by))
       OR (OLD.opened_at IS NOT NULL AND NEW.opened_at IS DISTINCT FROM OLD.opened_at)
       OR (NEW.revoked_at IS NOT NULL AND NEW.ended_by IS DISTINCT FROM app_user()) THEN
        RAISE EXCEPTION 'support_grant_fixed' USING ERRCODE = '23514';
    END IF;
    IF OLD.starts_at IS NULL AND NEW.starts_at IS NOT NULL AND (NEW.requested_at < now() - interval '7 days' OR coalesce(NEW.approved_by, NEW.confirmed_by) IS DISTINCT FROM app_user()
       OR gallery = NEW.emergency) THEN -- the gallery approves; for an emergency the platform's staff do
        RAISE EXCEPTION 'support_approval' USING ERRCODE = '23514';
    END IF;
    -- Somebody who is only here for support cannot let a colleague in, or keep an owner from ending it.
    IF gallery AND NOT EXISTS (
        SELECT 1 FROM memberships m JOIN member_roles mr ON mr.membership_id = m.id JOIN role_permissions rp ON rp.role_id = mr.role_id
         WHERE m.tenant_id = NEW.tenant_id AND m.user_id = app_user() AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now())
           AND rp.permission_key = 'settings.access.manage' AND rp.mode = 'allow') THEN
        RAISE EXCEPTION 'support_approver' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER support_grants_guard BEFORE INSERT OR UPDATE ON support_grants FOR EACH ROW EXECUTE FUNCTION guard_support_grant();

-- The support session this person has in this gallery at this moment. It ends by itself, when anyone ends it, and when they leave the staff.
CREATE FUNCTION support_session(p_user uuid, p_tenant uuid) RETURNS TABLE (id uuid, authorised_by uuid, scopes text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT g.id, coalesce(g.approved_by, g.confirmed_by), g.scopes FROM public.support_grants g
     WHERE g.agent_user_id = p_user AND g.tenant_id = p_tenant AND g.opened_at IS NOT NULL AND g.revoked_at IS NULL AND g.starts_at <= now() AND g.ends_at > now()
       AND EXISTS (SELECT 1 FROM public.platform_staff s WHERE s.user_id = p_user AND s.role IN ('SUP','PSA') AND s.revoked_at IS NULL)
     ORDER BY g.ends_at DESC LIMIT 1
$$;

-- What the acting person may do in the current gallery, as a member or for support. The API asks nothing else (access.ts).
CREATE VIEW acting_grants WITH (security_invoker = true) AS
SELECT rp.permission_key, rp.mode, rp.scope
  FROM memberships m JOIN member_roles mr ON mr.membership_id = m.id JOIN role_permissions rp ON rp.role_id = mr.role_id
 WHERE m.user_id = app_user() AND m.tenant_id = app_tenant() AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now())
UNION ALL
SELECT x.permission_key, 'allow', 'all' FROM support_session(app_user(), app_tenant()) s JOIN support_scopes x ON x.scope = ANY (s.scopes);

ALTER TABLE support_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON support_requests USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
CREATE POLICY platform_read ON support_requests FOR SELECT TO app_platform USING (true);
CREATE POLICY platform_all ON support_grants TO app_platform USING (true) WITH CHECK (true);
ALTER TABLE support_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_scopes FORCE ROW LEVEL SECURITY;
CREATE POLICY everyone_reads ON support_scopes FOR SELECT TO app, app_platform USING (true);

REVOKE ALL ON support_grants, support_requests, support_scopes, acting_grants FROM PUBLIC, anon, authenticated, app, app_platform;
GRANT SELECT ON support_grants, support_requests, support_scopes, acting_grants TO app;
GRANT INSERT ON support_requests TO app;
GRANT UPDATE (approved_by, starts_at, ends_at, revoked_at, ended_by) ON support_grants TO app;
GRANT SELECT, INSERT ON support_grants TO app_platform;
GRANT UPDATE (confirmed_by, starts_at, ends_at, opened_at, revoked_at, ended_by) ON support_grants TO app_platform;
GRANT SELECT ON support_requests, support_scopes TO app_platform;
REVOKE ALL ON FUNCTION guard_support_grant(), support_session(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION support_session(uuid, uuid) TO app;
