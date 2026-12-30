-- S-SET-01 gallery settings and S-SET-02 staff invitations (bible §14 settings screens, §6.3 time-boxed access).
-- The bible keeps GST registrations with the tenant (§26.1 "tenants, locations, gstins"); S-SET-01 says each
-- location can carry its own GSTIN, so the GSTIN sits on the location until S-SET-03 needs its own table.

ALTER TABLE tenants
    ADD COLUMN legal_name text,
    ADD COLUMN pan char(10) CHECK (pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
    ADD COLUMN languages text[] NOT NULL DEFAULT '{en}';

-- shortcut: hours are free text; structured hours with holidays and time zone come with the gallery profile (S-MKT).
ALTER TABLE locations
    ADD COLUMN address text,
    ADD COLUMN gstin char(15) CHECK (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
    ADD COLUMN hours text;

-- memberships.user_id must name someone who has signed in, so an invitation waits here, keyed by email,
-- until that person signs in with the same address and accepts it.
CREATE TABLE invitations (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    email text NOT NULL CHECK (email = lower(email)),
    role_id uuid NOT NULL REFERENCES roles,
    location_id uuid,                     -- location scope for the membership
    access_until timestamptz,             -- becomes memberships.expires_at (time-boxed access)
    invited_by uuid NOT NULL REFERENCES users,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','revoked')),
    expires_at timestamptz NOT NULL,      -- the invitation itself; resending moves it on
    created_at timestamptz NOT NULL DEFAULT now(),
    accepted_at timestamptz,
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
CREATE UNIQUE INDEX invitations_pending_uq ON invitations (tenant_id, email) WHERE status = 'pending';
CREATE INDEX invitations_email_ix ON invitations (email) WHERE status = 'pending';

CREATE TRIGGER invitation_role_guard BEFORE INSERT OR UPDATE ON invitations
    FOR EACH ROW EXECUTE FUNCTION guard_member_role();

-- The signed-in user's email, as the invitation lookups compare it.
CREATE FUNCTION app_user_email() RETURNS text LANGUAGE sql STABLE AS
$$ SELECT lower(email) FROM users WHERE id = app_user() $$;

ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invitations
    USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
-- The invitee sees their own open invitations before they belong to the gallery.
CREATE POLICY invitee_read ON invitations FOR SELECT
    USING (status = 'pending' AND email = app_user_email());
-- ...and the name of the gallery that invited them.
CREATE POLICY tenant_invited ON tenants FOR SELECT USING (EXISTS
    (SELECT 1 FROM invitations i WHERE i.tenant_id = tenants.id AND i.status = 'pending' AND i.email = app_user_email()));

GRANT SELECT, INSERT, UPDATE ON invitations TO app;
GRANT SELECT ON invitations TO app_worker, app_platform;
