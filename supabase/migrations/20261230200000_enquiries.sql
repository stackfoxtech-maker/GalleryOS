-- Contacts, consent and enquiries (bible §26.3 section 2, §12.7, §27.5; S-PUB-03, S-CRM-03).
-- Beyond the bible: enquiries.message (the visitor's question), contacts.created_at and one contact per
-- (gallery, user), so a collector who asks twice is one contact.
-- shortcut: threads, messages and replies in the app come with messaging (S-ACC-04); until then the gallery
-- answers by email or phone and marks the enquiry replied, which sets first_reply_at.

CREATE TABLE contacts (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    user_id uuid REFERENCES users,
    full_name text NOT NULL,
    email text,
    phone text,
    types text[] NOT NULL DEFAULT '{collector}',
    budget_band text,
    tax_id_enc bytea,                     -- PAN, field-encrypted; never an Aadhaar number
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, user_id)
);

CREATE TABLE consents (
    id uuid PRIMARY KEY,
    tenant_id uuid,
    subject_user_id uuid REFERENCES users,
    contact_id uuid REFERENCES contacts,
    purpose text NOT NULL,                -- 'enquiry_contact_share', 'email_marketing', 'whatsapp', ...
    action text NOT NULL CHECK (action IN ('granted','withdrawn')),
    notice_version text NOT NULL,
    source text NOT NULL,
    at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consents_contact_ix ON consents (contact_id, at);
-- S-CRM-02: consent history is append only.
CREATE TRIGGER consents_append BEFORE UPDATE OR DELETE ON consents
    FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE enquiries (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    contact_id uuid NOT NULL,
    artwork_id uuid,
    channel text NOT NULL,
    utm jsonb,
    message text NOT NULL CHECK (length(message) BETWEEN 1 AND 2000),
    stage text NOT NULL DEFAULT 'new' CHECK (stage IN
        ('new','qualified','presented','negotiating','on_approval','won','lost')),
    first_reply_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id),
    FOREIGN KEY (tenant_id, artwork_id) REFERENCES artworks (tenant_id, id)
);
CREATE INDEX enquiries_stage_ix ON enquiries (tenant_id, stage, id);
CREATE INDEX enquiries_contact_ix ON enquiries (tenant_id, contact_id);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['contacts','consents','enquiries'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant())'
                       ' WITH CHECK (tenant_id = app_tenant())', t);
    END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON contacts, enquiries TO app;
GRANT SELECT, INSERT ON consents TO app;
GRANT SELECT ON contacts, consents, enquiries TO app_worker, app_platform;

-- S-PUB-03: a visitor enquires from a public page, outside any gallery. This owner-run function says which
-- gallery and work a slug names, only when the public page shows the work (same rules as public_artwork),
-- and how many enquiries the signed-in person sent in the last day, across all galleries (§12.7 anti-abuse).
CREATE FUNCTION enquiry_target(p_slug text)
RETURNS TABLE (tenant_id uuid, artwork_id uuid, title text, sent_today int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT a.tenant_id, a.id, a.title,
           (SELECT count(*)::int FROM public.enquiries e JOIN public.contacts c ON c.id = e.contact_id
             WHERE c.user_id = public.app_user() AND e.created_at > now() - interval '1 day')
    FROM public.artworks a
    JOIN public.tenants t ON t.id = a.tenant_id
    WHERE a.slug = p_slug AND a.published_at IS NOT NULL
      AND a.status NOT IN ('draft','archived','returned')
      AND t.status NOT IN ('suspended','closed')
$$;
REVOKE ALL ON FUNCTION enquiry_target(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION enquiry_target(text) TO app;
