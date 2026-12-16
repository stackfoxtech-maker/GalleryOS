-- R0: tenancy, identity, access and platform tables.
-- Source: Developer Bible v2, §26.3 sections 1, 10, 11, 12 and 13, and the §6 catalogue.
-- Lines marked "supabase:" are changes for Supabase hosting (ADR 0002). Everything else follows the bible.
-- Later migrations add their own tables, RLS policies and grants: the GRANT ... ON ALL TABLES below only covers
-- tables that exist now.

-- Database roles. None may own tables or bypass row-level security.
DO $$
DECLARE r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['app','app_worker','app_platform','app_hr'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('CREATE ROLE %I NOLOGIN NOBYPASSRLS', r);
        END IF;
    END LOOP;
END $$;

CREATE FUNCTION app_tenant() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE FUNCTION app_user() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% row is locked', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END $$;

-- 1. Tenancy, identity and access ------------------------------------------------------------
CREATE TABLE tenants (
    id uuid PRIMARY KEY,
    name text NOT NULL,
    slug text NOT NULL UNIQUE,
    country char(2) NOT NULL DEFAULT 'IN',
    currency char(3) NOT NULL DEFAULT 'INR',
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('trial','active','past_due','suspended','closed')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE locations (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    name text NOT NULL,
    kind text NOT NULL CHECK (kind IN
        ('gallery','storage','fair','vendor','client','borrower','transit')),
    UNIQUE (tenant_id, id)
);

CREATE TABLE users (
    id uuid PRIMARY KEY REFERENCES auth.users, -- supabase: same id as the Supabase Auth user
    email text,
    phone text,
    display_name text NOT NULL,
    handle text UNIQUE,
    deleted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (email IS NOT NULL OR phone IS NOT NULL OR deleted_at IS NOT NULL)
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));
CREATE UNIQUE INDEX users_phone_uq ON users (phone);

CREATE TABLE permissions (    -- domain.resource.action
    key text PRIMARY KEY,
    description text NOT NULL
);

CREATE TABLE roles (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES tenants, -- null for built-in roles
    code text NOT NULL,
    name text NOT NULL,
    default_scope text NOT NULL
        CHECK (default_scope IN ('all','location','team','own','booth','self')),
    UNIQUE NULLS NOT DISTINCT (tenant_id, code)
);

CREATE TABLE role_permissions (
    role_id uuid NOT NULL REFERENCES roles ON DELETE CASCADE,
    permission_key text NOT NULL REFERENCES permissions,
    mode text NOT NULL CHECK (mode IN ('allow','draft','approval')),
    scope text NOT NULL DEFAULT 'all'
        CHECK (scope IN ('all','location','team','own','booth','self')),
    PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE memberships (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    user_id uuid NOT NULL REFERENCES users,
    location_id uuid,
    status text NOT NULL DEFAULT 'invited'
        CHECK (status IN ('invited','active','suspended','ended')),
    expires_at timestamptz,               -- time-boxed roles and exits
    UNIQUE (tenant_id, user_id),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

CREATE TABLE member_roles (
    tenant_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    role_id uuid NOT NULL REFERENCES roles,
    PRIMARY KEY (membership_id, role_id),
    FOREIGN KEY (tenant_id, membership_id) REFERENCES memberships (tenant_id, id)
);

CREATE TABLE approvals (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    action text NOT NULL,                 -- 'discount', 'refund', 'payout_release', ...
    entity text NOT NULL,
    entity_id uuid NOT NULL,
    payload jsonb NOT NULL DEFAULT '{}',
    requested_by uuid NOT NULL REFERENCES users,
    decided_by uuid REFERENCES users,
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','approved','rejected','expired','cancelled')),
    single_approver boolean NOT NULL DEFAULT false, -- set by the server only
    requested_at timestamptz NOT NULL DEFAULT now(),
    decided_at timestamptz,
    UNIQUE (tenant_id, id),
    CHECK ((status IN ('approved','rejected')) = (decided_by IS NOT NULL)),
    CHECK (decided_by IS NULL OR decided_by <> requested_by OR single_approver)
);

CREATE TABLE support_grants (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    agent_user_id uuid NOT NULL REFERENCES users,
    scope text NOT NULL,
    approved_by uuid NOT NULL REFERENCES users,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    revoked_at timestamptz,
    CHECK (ends_at > starts_at AND ends_at <= starts_at + interval '24 hours')
);

-- 10. Platform -------------------------------------------------------------------------------
CREATE TABLE audit_log (
    id uuid PRIMARY KEY,
    tenant_id uuid,
    actor_id uuid,
    action text NOT NULL,
    entity text NOT NULL,
    entity_id uuid NOT NULL,
    diff jsonb,
    ip inet,
    at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE outbox (
    event_id uuid PRIMARY KEY,
    tenant_id uuid,
    type text NOT NULL,
    version int NOT NULL DEFAULT 1,
    aggregate_id uuid NOT NULL,
    data jsonb NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz
);
CREATE INDEX outbox_pending_ix ON outbox (occurred_at) WHERE published_at IS NULL;

CREATE TABLE idempotency_keys (
    tenant_id uuid NOT NULL REFERENCES tenants,
    key text NOT NULL,
    request_sha256 bytea NOT NULL,
    response jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, key)
);

-- 11. Guards enforced in the database --------------------------------------------------------
CREATE TRIGGER audit_append BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TRIGGER approval_locked BEFORE UPDATE OR DELETE ON approvals
    FOR EACH ROW WHEN (OLD.status <> 'pending') EXECUTE FUNCTION forbid_change();

CREATE FUNCTION guard_member_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM roles r WHERE r.id = NEW.role_id
                   AND (r.tenant_id IS NULL OR r.tenant_id = NEW.tenant_id)) THEN
        RAISE EXCEPTION 'foreign_role' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER member_roles_guard BEFORE INSERT OR UPDATE ON member_roles
    FOR EACH ROW EXECUTE FUNCTION guard_member_role();

-- supabase: every Supabase Auth sign-up gets its public.users row.
-- shortcut: email/phone changes in Supabase Auth are not copied over yet; add an UPDATE trigger with account settings.
CREATE FUNCTION handle_new_auth_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    INSERT INTO public.users (id, email, phone, display_name)
    VALUES (NEW.id, nullif(NEW.email, ''), nullif(NEW.phone, ''),
            coalesce(nullif(NEW.raw_user_meta_data->>'display_name', ''),
                     split_part(nullif(NEW.email, ''), '@', 1), nullif(NEW.phone, ''), 'Member'));
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION handle_new_auth_user() FROM PUBLIC;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION handle_new_auth_user();

-- 12. Row-level security ---------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['locations','member_roles','approvals','support_grants','idempotency_keys']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant())'
                       ' WITH CHECK (tenant_id = app_tenant())', t);
    END LOOP;
    -- tables with their own rules
    FOREACH t IN ARRAY ARRAY['tenants','roles','role_permissions','memberships','audit_log','outbox']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    END LOOP;
END $$;

CREATE POLICY tenant_read ON tenants FOR SELECT USING (id = app_tenant() OR EXISTS
    (SELECT 1 FROM memberships m WHERE m.tenant_id = tenants.id AND m.user_id = app_user()));
CREATE POLICY tenant_own ON tenants FOR ALL
    USING (id = app_tenant()) WITH CHECK (id = app_tenant());

CREATE POLICY roles_read ON roles FOR SELECT
    USING (tenant_id IS NULL OR tenant_id = app_tenant());
CREATE POLICY roles_write ON roles FOR ALL
    USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

CREATE POLICY rp_read ON role_permissions FOR SELECT
    USING (EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id));
CREATE POLICY rp_write ON role_permissions FOR ALL
    USING (EXISTS (SELECT 1 FROM roles r WHERE r.id = role_id AND r.tenant_id = app_tenant()))
    WITH CHECK (EXISTS (SELECT 1 FROM roles r
                        WHERE r.id = role_id AND r.tenant_id = app_tenant()));

CREATE POLICY membership_tenant ON memberships FOR ALL
    USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
CREATE POLICY membership_self ON memberships FOR SELECT USING (user_id = app_user());

CREATE POLICY audit_read ON audit_log FOR SELECT USING (tenant_id = app_tenant());
CREATE POLICY audit_write ON audit_log FOR INSERT
    WITH CHECK (tenant_id IS NULL OR tenant_id = app_tenant());

CREATE POLICY outbox_add ON outbox FOR INSERT TO app
    WITH CHECK (tenant_id IS NOT DISTINCT FROM app_tenant());
CREATE POLICY outbox_read ON outbox FOR SELECT TO app USING (tenant_id = app_tenant());
CREATE POLICY outbox_worker ON outbox TO app_worker USING (true) WITH CHECK (true);

CREATE POLICY tenant_platform ON tenants FOR ALL TO app_platform
    USING (true) WITH CHECK (true);
CREATE POLICY audit_platform ON audit_log FOR SELECT TO app_platform USING (tenant_id IS NULL);
CREATE POLICY outbox_platform ON outbox FOR INSERT TO app_platform WITH CHECK (true);

-- 13. Grants ---------------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO app, app_worker, app_platform, app_hr;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO app_worker, app_platform;
GRANT UPDATE ON outbox TO app_worker;
GRANT INSERT ON audit_log, outbox TO app_worker, app_platform;
GRANT UPDATE (status) ON tenants TO app_platform;

REVOKE INSERT, UPDATE, DELETE ON permissions FROM app;
REVOKE DELETE ON approvals, audit_log FROM app;

-- supabase: browsers never read tables directly (ADR 0002). Close the Data API roles off from this schema,
-- now and for tables that later migrations create.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;

-- Catalogue (§6) -----------------------------------------------------------------------------
-- The 56 permission keys of §6.5. Role-to-permission grants follow with the permission guard.
INSERT INTO permissions (key, description) VALUES
    ('inventory.work.read', 'View artworks'),
    ('inventory.work.write', 'Create and edit artworks'),
    ('inventory.work.publish', 'Publish artworks to the network'),
    ('inventory.work.archive', 'Archive artworks'),
    ('inventory.price.read', 'View prices'),
    ('inventory.price.write', 'Change prices'),
    ('inventory.cost.read', 'View cost price and margin'),
    ('inventory.location.write', 'Record artwork locations'),
    ('inventory.media.write', 'Upload and edit artwork media'),
    ('inventory.link.write', 'Manage artwork links'),
    ('inventory.import.run', 'Run inventory imports'),
    ('inventory.export.run', 'Run inventory exports'),
    ('crm.contact.read', 'View contacts'),
    ('crm.contact.write', 'Create and edit contacts'),
    ('crm.contact.merge', 'Merge duplicate contacts'),
    ('crm.contact.export', 'Export contacts'),
    ('crm.taxid.read', 'View collector PAN and tax IDs'),
    ('sales.hold.write', 'Place and release holds'),
    ('sales.offer.write', 'Make and counter offers'),
    ('sales.discount.approve', 'Approve discounts above the limit'),
    ('sales.invoice.draft', 'Draft invoices'),
    ('sales.invoice.issue', 'Issue invoices'),
    ('sales.creditnote.issue', 'Issue credit notes'),
    ('finance.payment.record', 'Record payments'),
    ('finance.refund.approve', 'Approve refunds'),
    ('finance.payout.prepare', 'Prepare payouts'),
    ('finance.payout.release', 'Release payouts'),
    ('finance.ledger.read', 'View the ledger'),
    ('finance.tax.configure', 'Configure tax settings'),
    ('finance.report.read', 'View finance reports'),
    ('consignment.agreement.read', 'View consignment agreements'),
    ('consignment.agreement.write', 'Create and edit consignment agreements'),
    ('consignment.agreement.end', 'End consignment agreements'),
    ('exhibition.project.write', 'Manage exhibition projects'),
    ('care.condition.write', 'Write condition reports'),
    ('care.loan.approve', 'Approve loans'),
    ('care.shipment.write', 'Manage shipments'),
    ('catalogue.publication.write', 'Create and edit publications'),
    ('catalogue.publication.approve', 'Approve publications'),
    ('marketing.campaign.send', 'Send campaigns'),
    ('marketing.post.publish', 'Publish posts'),
    ('presence.site.publish', 'Publish the gallery website'),
    ('presence.profile.write', 'Edit the gallery profile'),
    ('hr.person.read', 'View staff records'),
    ('hr.person.write', 'Edit staff records'),
    ('hr.pay.read', 'View staff pay'),
    ('hr.leave.approve', 'Approve leave'),
    ('hr.claim.approve', 'Approve claims'),
    ('hr.payroll.export', 'Export payroll'),
    ('settings.org.write', 'Edit organisation settings'),
    ('settings.access.manage', 'Manage members and roles'),
    ('settings.integration.manage', 'Manage integrations'),
    ('approvals.decide', 'Decide approval requests'),
    ('audit.log.read', 'View the audit log'),
    ('data.export.full', 'Export all gallery data'),
    ('ai.copilot.use', 'Use the copilot');

-- Built-in gallery roles of §6.2. The bible states keys are app-generated UUID v7; these fixed rows are looked up by code.
-- Scopes the bible describes outside the allowed list are mapped: SAL "own and shared" -> own,
-- CUR "shows" -> team, CA "finance, read only, time-boxed" -> all, TEC "assigned jobs" -> own.
INSERT INTO roles (id, tenant_id, code, name, default_scope)
SELECT gen_random_uuid(), NULL, code, name, scope FROM (VALUES
    ('OWN', 'Owner', 'all'),
    ('DIR', 'Director', 'all'),
    ('MGR', 'Gallery manager', 'location'),
    ('SAL', 'Sales or art advisor', 'own'),
    ('REG', 'Registrar', 'all'),
    ('CUR', 'Curator', 'team'),
    ('MKT', 'Marketing and content', 'all'),
    ('FIN', 'Accountant (in house)', 'all'),
    ('CA', 'External chartered accountant', 'all'),
    ('HR', 'HR manager', 'all'),
    ('TEC', 'Art handler or technician', 'own'),
    ('FD', 'Front desk', 'location'),
    ('INT', 'Intern', 'location'),
    ('FAIR', 'Temporary fair staff', 'booth')
) AS r(code, name, scope);
