-- Unclaimed listings, claims on them and disputes (bible §9.3, §11.2; S-PUB-20, S-ADM-03).
-- A claim is made by a gallery that has an account, so it sits behind that gallery's wall like its other records.

-- Taken off the network because the gallery asked. The row stays, so nobody adds the same listing again.
ALTER TABLE gallery_profiles ADD COLUMN removed_at timestamptz;
CREATE OR REPLACE VIEW listed_galleries AS
SELECT p.id, p.tenant_id, p.slug, p.name, p.city, p.state, p.verification_level, p.quality_score, p.about, p.phone,
       p.email, p.website, p.whatsapp, p.instagram, p.specialisms, p.by_appointment, p.places, p.highlights,
       p.cover_key, p.cover_alt, p.logo_key, p.published_at, coalesce(t.languages, '{}') AS languages
  FROM gallery_profiles p LEFT JOIN tenants t ON t.id = p.tenant_id
 WHERE p.state IN ('published','unclaimed') AND p.removed_at IS NULL AND (t.id IS NULL OR t.status NOT IN ('suspended','closed'));

CREATE TABLE listing_claims (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,        -- the gallery the listing should go to
    profile_id uuid NOT NULL REFERENCES gallery_profiles,
    claimant_id uuid NOT NULL REFERENCES users,
    claimant_email text,                               -- the address they signed in with
    domain_proof boolean NOT NULL DEFAULT false,       -- that address is on the listing's own website
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','waiting','more_info','approved','rejected','withdrawn','reversed')),
    note text,                                         -- from the gallery
    answer text,                                       -- from staff
    reviewer_id uuid REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    submitted_at timestamptz,
    decided_at timestamptz,
    reversible_until timestamptz,                      -- the appeal window of an approved claim
    listing_before jsonb,                              -- what a reversal puts back
    draft_before jsonb,
    UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX listing_claims_open_uq ON listing_claims (tenant_id, profile_id) WHERE status IN ('draft','waiting','more_info');
CREATE INDEX listing_claims_profile_ix ON listing_claims (profile_id, status);

ALTER TABLE listing_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE listing_claims FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON listing_claims TO app USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
CREATE POLICY platform_all ON listing_claims TO app_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT (id, tenant_id, profile_id, claimant_id, claimant_email, domain_proof), UPDATE (claimant_id, claimant_email, domain_proof, status, note, submitted_at) ON listing_claims TO app;
GRANT SELECT, UPDATE (status, answer, reviewer_id, decided_at, profile_id) ON listing_claims TO app_platform;

CREATE FUNCTION guard_claim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF pg_has_role(current_user, 'app', 'USAGE') AND NOT (OLD.status IN ('draft','more_info') AND NEW.status IN (OLD.status, 'waiting', 'withdrawn')
       OR OLD.status = 'waiting' AND NEW.status = 'withdrawn') THEN
        RAISE EXCEPTION 'platform_only_state' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER claims_state BEFORE UPDATE ON listing_claims FOR EACH ROW EXECUTE FUNCTION guard_claim();

-- Proof for a claim is kept, opened, logged and wiped like the documents of a verification.
ALTER TABLE verification_documents
    ALTER COLUMN request_id DROP NOT NULL,
    ADD COLUMN claim_id uuid,
    ADD FOREIGN KEY (tenant_id, claim_id) REFERENCES listing_claims (tenant_id, id),
    ADD CONSTRAINT documents_one_owner CHECK (num_nonnulls(request_id, claim_id) = 1);
CREATE INDEX verification_documents_claim_ix ON verification_documents (claim_id);
GRANT SELECT (claim_id) ON verification_documents TO app;
ALTER TABLE verification_decisions
    DROP CONSTRAINT verification_decisions_subject_check,
    DROP CONSTRAINT verification_decisions_outcome_check,
    ADD CONSTRAINT verification_decisions_subject_check CHECK (subject IN ('listing','level_2','level_3','claim')),
    ADD CONSTRAINT verification_decisions_outcome_check CHECK (outcome IN ('approved','first_approval','more_info','rejected','split','reversed'));

-- Staff's own record of a listing: who was called, what was agreed, why it was removed.
CREATE TABLE listing_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id uuid NOT NULL REFERENCES gallery_profiles,
    author_id uuid NOT NULL DEFAULT app_user() REFERENCES users,
    body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
    at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX listing_notes_ix ON listing_notes (profile_id, at);
CREATE TRIGGER listing_notes_append BEFORE UPDATE OR DELETE ON listing_notes FOR EACH ROW EXECUTE FUNCTION forbid_change();
-- §9.3 "one-click removal request": anyone may ask, without an account.
CREATE TABLE removal_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id uuid NOT NULL REFERENCES gallery_profiles,
    email text CHECK (length(email) <= 254),
    reason text CHECK (length(reason) <= 1000),
    created_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz
);
CREATE INDEX removal_requests_ix ON removal_requests (profile_id) WHERE closed_at IS NULL;
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['listing_notes','removal_requests'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY platform_all ON %I TO app_platform USING (true) WITH CHECK (true)', t);
    END LOOP;
END $$;
GRANT SELECT, INSERT (profile_id, body) ON listing_notes TO app_platform;
GRANT SELECT, UPDATE (closed_at) ON removal_requests TO app_platform;

-- What a gallery may know before it claims: a listing nobody has, or one that changed hands within the appeal window.
CREATE FUNCTION claim_target(p_slug text) RETURNS TABLE (id uuid, name text, city text, website text, address text, state text, disputed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT p.id, p.name, p.city, p.website, p.places->0->>'address',
           CASE WHEN p.state = 'unclaimed' THEN 'free'
                WHEN EXISTS (SELECT 1 FROM public.listing_claims c WHERE c.profile_id = p.id AND c.status = 'approved' AND c.tenant_id = p.tenant_id AND c.reversible_until > now()) THEN 'contest'
                ELSE 'taken' END,
           (SELECT count(*) FROM public.listing_claims c WHERE c.profile_id = p.id AND c.status IN ('waiting','more_info')) + (p.state <> 'unclaimed')::int > 1
      FROM public.gallery_profiles p WHERE p.slug = p_slug AND p.removed_at IS NULL AND p.state <> 'suspended'
$$;

-- The listing behind one of this gallery's own claims, whoever has it now.
CREATE FUNCTION claim_name(p_profile uuid) RETURNS TABLE (name text, slug text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT p.name, p.slug FROM public.gallery_profiles p
     WHERE p.id = p_profile AND EXISTS (SELECT 1 FROM public.listing_claims c WHERE c.profile_id = p.id AND c.tenant_id = public.app_tenant())
$$;

-- False when there is no such unclaimed listing. A few open requests are enough: more are dropped without a word.
CREATE FUNCTION request_removal(p_slug text, p_email text, p_reason text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
    SELECT p.id INTO v_id FROM public.gallery_profiles p WHERE p.slug = p_slug AND p.state = 'unclaimed' AND p.removed_at IS NULL FOR UPDATE;
    IF v_id IS NULL THEN RETURN false; END IF;
    INSERT INTO public.removal_requests (profile_id, email, reason) SELECT v_id, p_email, p_reason
     WHERE (SELECT count(*) FROM public.removal_requests r WHERE r.profile_id = v_id AND r.closed_at IS NULL) < 5;
    RETURN true;
END $$;

-- §11.1 "unclaimed -> draft on approved claim": the listing keeps its address and name and takes in what the gallery
-- had already written in its own draft. Both rows are kept as they were, for a reversal.
CREATE FUNCTION take_over_listing(p_claim uuid, p_appeal interval) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.listing_claims; l public.gallery_profiles; d public.gallery_profiles;
BEGIN
    SELECT * INTO STRICT c FROM public.listing_claims WHERE id = p_claim FOR UPDATE;
    SELECT * INTO STRICT l FROM public.gallery_profiles WHERE id = c.profile_id FOR UPDATE;
    IF c.status NOT IN ('waiting','more_info') OR l.state <> 'unclaimed' OR l.removed_at IS NOT NULL THEN
        RAISE EXCEPTION 'listing_not_free' USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO d FROM public.gallery_profiles WHERE tenant_id = c.tenant_id FOR UPDATE;
    IF FOUND THEN
        IF d.state <> 'draft' THEN RAISE EXCEPTION 'has_own_page' USING ERRCODE = 'check_violation'; END IF;
        DELETE FROM public.gallery_profiles WHERE id = d.id;
    END IF;
    UPDATE public.gallery_profiles SET tenant_id = c.tenant_id, state = 'draft', verification_level = 1, about = d.about, phone = d.phone, email = d.email,
           website = coalesce(d.website, l.website), whatsapp = d.whatsapp, instagram = d.instagram,
           specialisms = CASE WHEN d.specialisms <> '{}' THEN d.specialisms ELSE l.specialisms END, by_appointment = coalesce(d.by_appointment, l.by_appointment),
           places = CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(d.places) x WHERE x->>'address' <> '') THEN d.places ELSE l.places END,
           highlights = coalesce(d.highlights, '{}'), cover_key = d.cover_key, cover_alt = d.cover_alt, logo_key = d.logo_key, version = l.version + 1, updated_at = now()
     WHERE id = l.id;
    UPDATE public.listing_claims SET status = 'approved', reversible_until = now() + p_appeal, listing_before = to_jsonb(l),
           draft_before = CASE WHEN d.id IS NOT NULL THEN to_jsonb(d) END WHERE id = p_claim;
END $$;

-- S-ADM-03 "an ownership change can be reversed within the appeal window". What the gallery wrote on the listing since
-- then goes with it; the draft it had before comes back.
CREATE FUNCTION give_back_listing(p_claim uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.listing_claims; b public.gallery_profiles;
BEGIN
    SELECT * INTO STRICT c FROM public.listing_claims WHERE id = p_claim FOR UPDATE;
    b := jsonb_populate_record(NULL::public.gallery_profiles, c.listing_before);
    IF c.status <> 'approved' OR c.reversible_until < now() THEN RAISE EXCEPTION 'not_reversible' USING ERRCODE = 'check_violation'; END IF;
    UPDATE public.gallery_profiles SET tenant_id = NULL, state = 'unclaimed', verification_level = 0, name = b.name, city = b.city, about = b.about, phone = b.phone,
           email = b.email, website = b.website, whatsapp = b.whatsapp, instagram = b.instagram, specialisms = b.specialisms, by_appointment = b.by_appointment,
           places = b.places, highlights = '{}', cover_key = b.cover_key, cover_alt = b.cover_alt, logo_key = b.logo_key, pending = NULL, submitted_at = NULL,
           review_note = NULL, published_at = b.published_at, quality_score = 0, version = version + 1, updated_at = now()
     WHERE id = c.profile_id AND tenant_id = c.tenant_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_reversible' USING ERRCODE = 'check_violation'; END IF;
    IF c.draft_before IS NOT NULL THEN
        INSERT INTO public.gallery_profiles SELECT (jsonb_populate_record(NULL::public.gallery_profiles, c.draft_before)).*;
    END IF;
    UPDATE public.listing_claims SET status = 'reversed' WHERE id = p_claim;
END $$;

DO $$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['claim_target(text)','claim_name(uuid)','request_removal(text,text,text)','take_over_listing(uuid,interval)','give_back_listing(uuid)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION claim_target(text), claim_name(uuid), request_removal(text, text, text) TO app;
GRANT EXECUTE ON FUNCTION take_over_listing(uuid, interval), give_back_listing(uuid) TO app_platform;
