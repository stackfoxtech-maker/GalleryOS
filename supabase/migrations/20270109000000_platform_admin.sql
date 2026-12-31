-- Platform staff and their first screens (bible §6.3, §11.2; S-ADM-01, S-ADM-02).
-- Staff act through the role app_platform, never through a gallery's access: the API switches to it for one
-- transaction (docs/runbooks/database-roles.md). No gallery is set there, so the tenant walls hide every business
-- record, and staff see only what the policies and functions below open to them.

CREATE TABLE platform_staff (
    user_id uuid NOT NULL REFERENCES users,
    role text NOT NULL CHECK (role IN ('PSA','VER','TNS','SUP','PCUR','PFIN')),
    granted_by uuid REFERENCES users,             -- null: the first one, added by hand
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    PRIMARY KEY (user_id, role)
);
ALTER TABLE platform_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_staff FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_platform ON platform_staff FOR ALL TO app_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON platform_staff TO app_platform;
GRANT SELECT ON listed_galleries, listed_works, listed_artists TO app_platform;
CREATE POLICY audit_platform_write ON audit_log FOR INSERT TO app_platform WITH CHECK (tenant_id IS NULL);

-- S-ADM-01: why a gallery is suspended, and what to put it back to.
ALTER TABLE tenants
    ADD COLUMN status_reason text,
    ADD COLUMN suspended_from text;
GRANT UPDATE (status, status_reason, suspended_from) ON tenants TO app_platform;

-- A suspended or closed gallery may look but not change: the API makes its transactions read only.
CREATE FUNCTION tenant_locked(p_tenant uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (SELECT 1 FROM public.tenants WHERE id = p_tenant AND status IN ('suspended','closed'))
$$;
REVOKE ALL ON FUNCTION tenant_locked(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tenant_locked(uuid) TO app;

-- §11.2 verification --------------------------------------------------------------------------------------------
CREATE TABLE verification_requests (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    level int NOT NULL CHECK (level IN (2, 3)),
    status text NOT NULL DEFAULT 'draft' CHECK (status IN
        ('draft','waiting','in_review','more_info','approved','rejected','expired')),
    note text,                                    -- from the gallery
    answer text,                                  -- from the reviewer
    reviewer_id uuid REFERENCES users,
    first_approver uuid REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    submitted_at timestamptz,
    decided_at timestamptz,
    UNIQUE (tenant_id, id),
    CHECK (status <> 'approved' OR level < 3 OR coalesce(first_approver <> reviewer_id, false))  -- two people for the highest level
);
CREATE UNIQUE INDEX verification_open_uq ON verification_requests (tenant_id) WHERE status IN ('draft','waiting','in_review','more_info');

-- Sealed by the API before they get here. The gallery sees that a document is there, never the file again.
-- shortcut: files live in the database; move them to object storage when they pass a few GB.
CREATE TABLE verification_documents (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    request_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('gstin','udyam','incorporation','address','bank','terms')),
    file_name text NOT NULL,
    mime text NOT NULL CHECK (mime IN ('application/pdf','image/jpeg','image/png')),
    sha256 bytea NOT NULL,
    data_enc bytea,                               -- null once its retention date has passed
    uploaded_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    delete_after date NOT NULL DEFAULT current_date + 90,
    FOREIGN KEY (tenant_id, request_id) REFERENCES verification_requests (tenant_id, id)
);
CREATE INDEX verification_documents_request_ix ON verification_documents (request_id);

-- "Every decision stores reviewer, evidence and rule version." A decision about a listing has no request.
CREATE TABLE verification_decisions (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    request_id uuid REFERENCES verification_requests,
    subject text NOT NULL CHECK (subject IN ('listing','level_2','level_3')),
    outcome text NOT NULL CHECK (outcome IN ('approved','first_approval','more_info','rejected')),
    reviewer_id uuid NOT NULL REFERENCES users,
    checks text[] NOT NULL,
    evidence jsonb NOT NULL,                      -- the listing as reviewed, or the documents with their hashes
    note text,
    rule_version text NOT NULL,
    at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_decisions_ix ON verification_decisions (tenant_id, at DESC);
CREATE TRIGGER verification_decisions_append BEFORE UPDATE OR DELETE ON verification_decisions
    FOR EACH ROW EXECUTE FUNCTION forbid_change();

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['verification_requests','verification_documents','verification_decisions'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I TO app USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
        EXECUTE format('CREATE POLICY platform_all ON %I TO app_platform USING (true) WITH CHECK (true)', t);
    END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE (status, note, submitted_at) ON verification_requests TO app;
GRANT SELECT (id, tenant_id, request_id, kind, file_name, created_at), INSERT, DELETE ON verification_documents TO app;
GRANT SELECT, UPDATE ON verification_requests TO app_platform;
GRANT SELECT, UPDATE (delete_after) ON verification_documents TO app_platform;
GRANT SELECT, INSERT ON verification_decisions TO app_platform;

-- A gallery moves its own request only from draft or "more needed" to waiting.
CREATE FUNCTION guard_verification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF pg_has_role(current_user, 'app', 'USAGE') AND (TG_OP = 'INSERT' AND NEW.status <> 'draft'
       OR TG_OP = 'UPDATE' AND NOT (OLD.status IN ('draft','more_info') AND NEW.status IN (OLD.status, 'waiting'))) THEN
        RAISE EXCEPTION 'platform_only_state' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER verification_state BEFORE INSERT OR UPDATE ON verification_requests
    FOR EACH ROW EXECUTE FUNCTION guard_verification();

-- The badge stands for the registration that was checked: another PAN or GSTIN takes it off (S-SET-01).
CREATE FUNCTION recheck_business() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE public.gallery_profiles SET verification_level = 1, updated_at = now()
     WHERE tenant_id = (CASE TG_TABLE_NAME WHEN 'tenants' THEN to_jsonb(NEW)->>'id' ELSE to_jsonb(NEW)->>'tenant_id' END)::uuid AND verification_level > 1;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION recheck_business() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER tenants_recheck AFTER UPDATE OF pan ON tenants
    FOR EACH ROW WHEN (OLD.pan IS NOT NULL AND NEW.pan IS DISTINCT FROM OLD.pan) EXECUTE FUNCTION recheck_business();
CREATE TRIGGER locations_recheck AFTER UPDATE OF gstin ON locations
    FOR EACH ROW WHEN (OLD.gstin IS NOT NULL AND NEW.gstin IS DISTINCT FROM OLD.gstin) EXECUTE FUNCTION recheck_business();

-- Hourly: a gallery that never sends what was asked for, and documents past their retention date.
CREATE FUNCTION tidy_verification() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.verification_requests SET status = 'expired', decided_at = now() WHERE status = 'more_info' AND decided_at < now() - interval '30 days';
    UPDATE public.verification_documents SET data_enc = NULL WHERE data_enc IS NOT NULL AND delete_after < current_date;
$$;
REVOKE ALL ON FUNCTION tidy_verification() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION tidy_verification() TO app;

-- A colleague's name, for the history of a decision. Only staff are named.
CREATE FUNCTION platform_name(p_user uuid DEFAULT public.app_user()) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT u.display_name FROM public.users u WHERE u.id = p_user AND EXISTS (SELECT 1 FROM public.platform_staff s WHERE s.user_id = u.id)
$$;

-- What staff may know about a gallery without a support grant: its account, counts and setup, no business record.
CREATE FUNCTION platform_galleries(p_tenant uuid DEFAULT NULL, p_q text DEFAULT NULL, p_status text DEFAULT NULL, p_limit int DEFAULT 51, p_offset int DEFAULT 0)
RETURNS TABLE (id uuid, name text, slug text, status text, status_reason text, created_at timestamptz, profile_state text, profile_slug text, city text,
               verification_level int, members int, works int, public_works int, last_active timestamptz, failed_emails int, setup text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT t.id, t.name, t.slug, t.status, t.status_reason, t.created_at, p.state, p.slug, p.city, coalesce(p.verification_level, 0),
           (SELECT count(*)::int FROM public.memberships m WHERE m.tenant_id = t.id AND m.status = 'active'),
           (SELECT count(*)::int FROM public.artworks a WHERE a.tenant_id = t.id AND a.status <> 'archived'),
           (SELECT count(*)::int FROM public.artworks a WHERE a.tenant_id = t.id AND a.published_at IS NOT NULL),
           (SELECT max(l.at) FROM public.audit_log l WHERE l.tenant_id = t.id),
           (SELECT count(*)::int FROM public.outbox o WHERE o.tenant_id = t.id AND o.published_at IS NULL AND o.attempts >= 10),
           array_remove(ARRAY[
               CASE WHEN t.legal_name IS NULL OR t.pan IS NULL THEN 'legal name and PAN' END,
               CASE WHEN NOT EXISTS (SELECT 1 FROM public.locations l WHERE l.tenant_id = t.id AND l.gstin IS NOT NULL) THEN 'GSTIN' END,
               CASE WHEN NOT EXISTS (SELECT 1 FROM public.artworks a WHERE a.tenant_id = t.id) THEN 'first work' END,
               CASE WHEN p.state IS DISTINCT FROM 'published' THEN 'public profile' END,
               CASE WHEN NOT EXISTS (SELECT 1 FROM public.invoices i WHERE i.tenant_id = t.id AND i.status <> 'draft') THEN 'first invoice' END], NULL)
      FROM public.tenants t LEFT JOIN public.gallery_profiles p ON p.tenant_id = t.id
     WHERE (p_tenant IS NULL OR t.id = p_tenant) AND (p_status IS NULL OR t.status = p_status)
       AND (p_q IS NULL OR t.name ILIKE '%' || p_q || '%' OR t.slug ILIKE p_q || '%' OR p.city ILIKE p_q || '%')
     ORDER BY t.created_at DESC, t.id LIMIT p_limit OFFSET p_offset
$$;

-- Who to write to about the account.
CREATE FUNCTION platform_owners(p_tenant uuid) RETURNS TABLE (display_name text, email text, phone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT u.display_name, u.email, u.phone FROM public.memberships m JOIN public.member_roles mr ON mr.membership_id = m.id
      JOIN public.roles r ON r.id = mr.role_id JOIN public.users u ON u.id = m.user_id
     WHERE m.tenant_id = p_tenant AND m.status = 'active' AND r.tenant_id IS NULL AND r.code = 'OWN' AND u.deleted_at IS NULL ORDER BY u.display_name
$$;

-- S-ADM-02: the registered facts a reviewer compares with the documents, and signs of a duplicate or a risk.
CREATE FUNCTION platform_business(p_tenant uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT jsonb_build_object('legal_name', t.legal_name, 'pan', t.pan,
        'locations', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'address', l.address, 'gstin', l.gstin) ORDER BY l.name), '[]')
                        FROM public.locations l WHERE l.tenant_id = t.id AND l.kind = 'gallery'),
        'completed_sales', (SELECT count(*) FROM public.invoices i WHERE i.tenant_id = t.id AND i.status = 'paid'),
        'signals', (SELECT coalesce(jsonb_agg(jsonb_build_object('signal', s.signal, 'gallery', s.name, 'id', s.id)), '[]') FROM (
            SELECT 'same PAN' AS signal, o.name, o.id FROM public.tenants o WHERE o.id <> t.id AND o.pan = t.pan
            UNION SELECT 'same GSTIN', o.name, o.id FROM public.locations a JOIN public.locations b ON b.gstin = a.gstin AND b.tenant_id <> a.tenant_id
                    JOIN public.tenants o ON o.id = b.tenant_id WHERE a.tenant_id = t.id
            UNION SELECT 'same phone', q.name, q.tenant_id FROM public.gallery_profiles q WHERE q.id <> p.id AND regexp_replace(q.phone, '\D', '', 'g') = regexp_replace(p.phone, '\D', '', 'g')
            UNION SELECT 'similar name in the same city', q.name, q.tenant_id FROM public.gallery_profiles q WHERE q.id <> p.id AND lower(q.city) = lower(p.city) AND extensions.similarity(q.name, p.name) > 0.6
            UNION SELECT 'suspended before', t.name, t.id WHERE EXISTS (SELECT 1 FROM public.audit_log l WHERE l.tenant_id IS NULL AND l.entity_id = t.id AND l.action = 'tenant.suspend')) s))
      FROM public.tenants t LEFT JOIN public.gallery_profiles p ON p.tenant_id = t.id WHERE t.id = p_tenant
$$;
DO $$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['platform_name(uuid)','platform_galleries(uuid,text,text,int,int)','platform_owners(uuid)','platform_business(uuid)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO app_platform', f);
    END LOOP;
END $$;
