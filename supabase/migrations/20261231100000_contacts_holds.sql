-- Contacts (S-CRM-01/02) and holds (S-SAL-01, bible §26.3 section 2, INV-R2).

-- Contacts ------------------------------------------------------------------------------------
-- merged_into: a merged contact stays as a pointer, because its consent history may never change (S-CRM-02).
ALTER TABLE contacts
    ADD COLUMN tags text[] NOT NULL DEFAULT '{}',
    ADD COLUMN interests text[] NOT NULL DEFAULT '{}',
    ADD COLUMN advisor_id uuid REFERENCES users,
    ADD COLUMN merged_into uuid,
    ADD FOREIGN KEY (tenant_id, merged_into) REFERENCES contacts (tenant_id, id),
    ADD CHECK (merged_into <> id),
    ADD CHECK (email = lower(email)),
    ADD CHECK (types <@ '{collector,designer,institution,press,vendor}' AND cardinality(types) > 0);
CREATE INDEX contacts_email_ix ON contacts (tenant_id, email);
CREATE INDEX contacts_merged_ix ON contacts (tenant_id, merged_into) WHERE merged_into IS NOT NULL;

-- What the visitor typed stays with the enquiry, so it neither overwrites nor is lost to the gallery's record.
ALTER TABLE enquiries
    ADD COLUMN sender_name text,
    ADD COLUMN sender_email text,
    ADD COLUMN sender_phone text;

-- Hand-logged notes, calls and visits.
CREATE TABLE activities (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    contact_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('note','call','visit','meeting')),
    body text NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
    created_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id)
);
CREATE INDEX activities_contact_ix ON activities (tenant_id, contact_id, created_at);

-- Holds ---------------------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

-- shortcut: a copy gets its row when it is first held, and is named by number ("3/25"). The bible's label
-- (for proofs) and per-copy status, price and location come with the editions screen (S-INV-05).
CREATE TABLE editions (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    artwork_id uuid NOT NULL,
    copy_no int NOT NULL CHECK (copy_no >= 1),
    UNIQUE (tenant_id, id),
    UNIQUE (artwork_id, copy_no),
    FOREIGN KEY (tenant_id, artwork_id) REFERENCES artworks (tenant_id, id)
);

CREATE TABLE holds (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    edition_id uuid NOT NULL,
    contact_id uuid NOT NULL,
    owner_id uuid NOT NULL REFERENCES users,   -- INV-R2: a hold needs holder, expiry and owner
    period tstzrange NOT NULL CHECK (upper(period) IS NOT NULL AND NOT isempty(period)),
    note text,
    created_at timestamptz NOT NULL DEFAULT now(),
    expiring_notified_at timestamptz,
    released_at timestamptz,
    release_reason text CHECK (release_reason IN ('released','expired','sold')),
    CHECK ((released_at IS NULL) = (release_reason IS NULL)),
    FOREIGN KEY (tenant_id, edition_id) REFERENCES editions (tenant_id, id),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id),
    -- §24.7: two holds on one copy can never overlap, whatever the code does.
    EXCLUDE USING gist (edition_id WITH =, period WITH &&) WHERE (released_at IS NULL)
);
CREATE INDEX holds_tenant_ix ON holds (tenant_id, released_at);
CREATE INDEX holds_contact_ix ON holds (tenant_id, contact_id);
CREATE INDEX holds_due_ix ON holds (upper(period)) WHERE released_at IS NULL;

-- Collectors waiting for a work, first come first served (by id, which is time-ordered).
CREATE TABLE waitlist (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    artwork_id uuid NOT NULL,
    contact_id uuid NOT NULL,
    added_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (artwork_id, contact_id),
    FOREIGN KEY (tenant_id, artwork_id) REFERENCES artworks (tenant_id, id),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['activities','editions','holds','waitlist'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant())'
                       ' WITH CHECK (tenant_id = app_tenant())', t);
    END LOOP;
END $$;

GRANT SELECT, INSERT ON activities, editions TO app;
GRANT UPDATE (contact_id) ON activities TO app;   -- merging contacts; the notes themselves stay as written
GRANT UPDATE (copy_no) ON editions TO app;        -- for INSERT ... ON CONFLICT DO UPDATE ... RETURNING
GRANT SELECT, INSERT, UPDATE ON holds TO app;
GRANT SELECT, INSERT, UPDATE, DELETE ON waitlist TO app;
GRANT SELECT ON activities, editions, holds, waitlist TO app_worker, app_platform;

-- The expiry job works across galleries: this names the holds that ended, or end within a day and have had no
-- alert, and the job then handles each inside its gallery. A hold made for a day or less gets no alert.
CREATE FUNCTION due_holds()
RETURNS TABLE (tenant_id uuid, hold_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT h.tenant_id, h.id FROM public.holds h
     WHERE h.released_at IS NULL
       AND (upper(h.period) <= now()
            OR (upper(h.period) <= now() + interval '1 day' AND h.expiring_notified_at IS NULL
                AND upper(h.period) - lower(h.period) > interval '1 day'))
     ORDER BY upper(h.period) LIMIT 100
$$;
REVOKE ALL ON FUNCTION due_holds() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION due_holds() TO app;
