-- S-ADM-10: switches for the whole platform or one gallery, law and tax facts that two people agree on, and who is staff.

-- 1. Switches. No row: on. What each one controls is in flags.ts.
CREATE TABLE feature_flags (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    flag text NOT NULL CHECK (flag ~ '^[a-z_]{3,40}$'),
    tenant_id uuid REFERENCES tenants, -- null: for everyone
    value text NOT NULL,
    note text NOT NULL CHECK (length(note) BETWEEN 1 AND 500),
    changed_by uuid NOT NULL REFERENCES users (id),
    changed_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE NULLS NOT DISTINCT (flag, tenant_id),
    -- 'stopped' beats what a gallery has: the kill switch. A gallery on 'default' does as everyone.
    CHECK (CASE WHEN tenant_id IS NULL THEN value IN ('on','off','stopped') ELSE value IN ('on','off','default') END)
);
ALTER TABLE feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE feature_flags FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON feature_flags TO app_platform USING (true) WITH CHECK (true);
REVOKE ALL ON feature_flags FROM PUBLIC, anon, authenticated, app;
GRANT SELECT, INSERT, UPDATE ON feature_flags TO app_platform;

CREATE FUNCTION flag_on(p_flag text, p_tenant uuid DEFAULT public.app_tenant()) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN e.value = 'stopped' THEN false ELSE coalesce(g.value, e.value, 'on') = 'on' END
      FROM (VALUES (1)) one LEFT JOIN public.feature_flags e ON e.flag = p_flag AND e.tenant_id IS NULL
      LEFT JOIN public.feature_flags g ON g.flag = p_flag AND g.tenant_id = p_tenant AND g.value <> 'default'
$$;

-- 2. Reference data. One person proposes, another approves, and only then it is in the tables the API reads.
CREATE TABLE art_treasure_artists (
    name text NOT NULL CHECK (length(name) BETWEEN 2 AND 200),
    key text NOT NULL GENERATED ALWAYS AS (btrim(lower(regexp_replace(name, '[^[:alnum:]]+', ' ', 'g')))) STORED,
    effective_from date NOT NULL,
    listed boolean NOT NULL DEFAULT true, -- false: no longer listed from this day
    source text NOT NULL,
    PRIMARY KEY (key, effective_from)
);
INSERT INTO art_treasure_artists (name, effective_from, source)
SELECT unnest(ARRAY['Abanindranath Tagore','Gaganendranath Tagore','Rabindranath Tagore','Amrita Sher-Gil','Jamini Roy','Nandalal Bose','Nicholas Roerich','Raja Ravi Varma','Sailoz Mookherjea']),
       '1972-09-09', 'Antiquities and Art Treasures Act 1972; confirm the notifications with counsel';
REVOKE ALL ON art_treasure_artists FROM PUBLIC, anon, authenticated, app, app_platform;
GRANT SELECT ON art_treasure_artists TO app, app_platform;

CREATE FUNCTION art_treasure(p_artist text) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT listed FROM art_treasure_artists WHERE key = btrim(lower(regexp_replace(p_artist, '[^[:alnum:]]+', ' ', 'g')))
                        AND effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date ORDER BY effective_from DESC LIMIT 1), false)
$$;

CREATE TABLE reference_changes (
    id uuid PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('legal_limit','tax_rate','art_treasure')),
    key text NOT NULL CHECK (length(key) BETWEEN 2 AND 200), -- a limit's code, an HSN, an artist's name
    name text CHECK (length(name) BETWEEN 2 AND 200),        -- what an HSN is for
    value bigint NOT NULL CHECK (value >= 0),                -- paise, basis points, or 1 and 0 for listed and not
    effective_from date NOT NULL,
    source text NOT NULL CHECK (length(source) BETWEEN 3 AND 300),
    state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','active','rejected','withdrawn')),
    proposed_by uuid NOT NULL REFERENCES users (id),
    proposed_at timestamptz NOT NULL DEFAULT now(),
    decided_by uuid REFERENCES users (id),
    decided_at timestamptz,
    CHECK (CASE kind WHEN 'tax_rate' THEN key ~ '^[0-9]{4,8}$' AND value <= 10000 AND name IS NOT NULL WHEN 'art_treasure' THEN value <= 1 ELSE value > 0 END),
    CHECK ((state = 'draft') = (decided_by IS NULL) AND (decided_by IS NULL) = (decided_at IS NULL)),
    CHECK (state NOT IN ('active','rejected') OR decided_by <> proposed_by)
);
CREATE UNIQUE INDEX reference_changes_draft_ux ON reference_changes (kind, lower(key), effective_from) WHERE state = 'draft';
ALTER TABLE reference_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE reference_changes FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON reference_changes TO app_platform USING (true) WITH CHECK (true);
REVOKE ALL ON reference_changes FROM PUBLIC, anon, authenticated, app;
GRANT SELECT, INSERT ON reference_changes TO app_platform;

-- The only way into the reference tables. A fact in force is never rewritten: documents were made with it.
CREATE FUNCTION decide_reference_change(p_id uuid, p_approve boolean) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    c public.reference_changes;
    today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
    n int;
    outcome text := CASE WHEN p_approve THEN 'active' ELSE 'rejected' END;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.platform_staff WHERE user_id = public.app_user() AND role = 'PSA' AND revoked_at IS NULL) THEN RETURN 'not_found'; END IF;
    SELECT * INTO c FROM public.reference_changes WHERE id = p_id FOR UPDATE;
    IF c.id IS NULL THEN RETURN 'not_found'; END IF;
    IF c.state <> 'draft' THEN RETURN 'decided'; END IF;
    IF c.proposed_by = public.app_user() THEN
        IF p_approve THEN RETURN 'second_person'; END IF;
        outcome := 'withdrawn';
    END IF;
    IF p_approve THEN
        IF c.effective_from < today AND NOT (c.kind = 'tax_rate' AND NOT EXISTS (SELECT 1 FROM public.tax_rates r WHERE r.tenant_id IS NULL AND r.hsn = c.key)) THEN RETURN 'past'; END IF;
        -- Proposed again for a day still to come: that corrects it.
        IF c.kind = 'legal_limit' THEN
            INSERT INTO public.legal_limits AS t (code, effective_from, value_minor, source) VALUES (c.key, c.effective_from, c.value, c.source)
                ON CONFLICT (code, effective_from) DO UPDATE SET value_minor = EXCLUDED.value_minor, source = EXCLUDED.source WHERE t.effective_from > today;
        ELSIF c.kind = 'tax_rate' THEN
            INSERT INTO public.tax_rates AS t (id, hsn, description, rate_bps, effective_from) VALUES (gen_random_uuid(), c.key, c.name, c.value, c.effective_from)
                ON CONFLICT (tenant_id, hsn, effective_from) DO UPDATE SET description = EXCLUDED.description, rate_bps = EXCLUDED.rate_bps WHERE t.effective_from > today;
        ELSE
            INSERT INTO public.art_treasure_artists AS t (name, effective_from, listed, source) VALUES (c.key, c.effective_from, c.value = 1, c.source)
                ON CONFLICT (key, effective_from) DO UPDATE SET listed = EXCLUDED.listed, source = EXCLUDED.source WHERE t.effective_from > today;
        END IF;
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n = 0 THEN RETURN 'in_force'; END IF;
    END IF;
    UPDATE public.reference_changes SET state = outcome, decided_by = public.app_user(), decided_at = now() WHERE id = p_id;
    RETURN outcome;
END $$;

-- 3. Staff. Their addresses are not open to app_platform, so these say only what the page needs.
CREATE FUNCTION platform_people() RETURNS TABLE (user_id uuid, name text, email text, role text, granted_by text, created_at timestamptz, revoked_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT s.user_id, u.display_name, u.email, s.role, public.platform_name(s.granted_by), s.created_at, s.revoked_at
      FROM public.platform_staff s JOIN public.users u ON u.id = s.user_id ORDER BY s.revoked_at IS NOT NULL, u.display_name, u.id, s.role
$$;
CREATE FUNCTION platform_find(p_email text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT id FROM public.users WHERE lower(email) = lower(p_email) AND deleted_at IS NULL
$$;

DO $$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['flag_on(text,uuid)','art_treasure(text)','decide_reference_change(uuid,boolean)','platform_people()','platform_find(text)'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION flag_on(text, uuid), art_treasure(text) TO app;
GRANT EXECUTE ON FUNCTION decide_reference_change(uuid, boolean), platform_people(), platform_find(text) TO app_platform;

-- 4. MG-3: a work by a listed artist is an art treasure too, whatever its gallery said about it. Otherwise as before.
CREATE OR REPLACE FUNCTION public.guard_invoice()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE l record;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status <> 'draft' THEN RAISE EXCEPTION 'issued_invoice_is_immutable' USING ERRCODE = 'check_violation'; END IF;
        RETURN OLD;
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'draft' THEN RAISE EXCEPTION 'issue_from_draft_only' USING ERRCODE = 'check_violation'; END IF;
        RETURN NEW;
    END IF;
    -- After issue only the status moves on. Generated columns are not computed yet in a BEFORE trigger, so skip them.
    IF OLD.status <> 'draft' THEN
        IF NEW.status = 'draft' OR (to_jsonb(NEW) - '{status,tax_minor,total_minor}'::text[])
                                   <> (to_jsonb(OLD) - '{status,tax_minor,total_minor}'::text[]) THEN
            RAISE EXCEPTION 'issued_invoice_is_immutable' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.status = 'draft' THEN RETURN NEW; END IF;

    -- Issuing.
    SELECT count(*) AS n, coalesce(sum(taxable_minor), 0) AS taxable, coalesce(sum(cgst_minor), 0) AS cgst,
           coalesce(sum(sgst_minor), 0) AS sgst, coalesce(sum(igst_minor), 0) AS igst,
           bool_or(hsn IS NULL OR tax_rate_bps IS NULL) AS untaxed
      INTO l FROM invoice_lines WHERE invoice_id = NEW.id;
    IF l.n = 0 OR (l.taxable, l.cgst, l.sgst, l.igst) IS DISTINCT FROM (NEW.taxable_minor::numeric, NEW.cgst_minor::numeric, NEW.sgst_minor::numeric, NEW.igst_minor::numeric) THEN
        RAISE EXCEPTION 'totals_do_not_match_lines' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.kind = 'tax_invoice' THEN
        IF NEW.gstin IS NOT NULL AND (l.untaxed OR NEW.place_of_supply IS NULL) THEN
            RAISE EXCEPTION 'tax_incomplete' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.currency = 'INR' AND l.taxable + l.cgst + l.sgst + l.igst > legal_limit('pan_required_above') AND NEW.buyer_tax_id_kind IS NULL THEN
            RAISE EXCEPTION 'pan_required' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.supply_type = 'export' AND EXISTS (SELECT 1 FROM invoice_lines x JOIN artworks a ON a.id = x.artwork_id JOIN artists r ON r.id = a.artist_id
                WHERE x.invoice_id = NEW.id AND (a.export_restriction <> 'none' OR art_treasure(r.name))) THEN
            RAISE EXCEPTION 'export_blocked' USING ERRCODE = 'check_violation';
        END IF;
        INSERT INTO compliance_flags (id, tenant_id, invoice_id, code)
        SELECT gen_random_uuid(), NEW.tenant_id, NEW.id, 'resale_share_review'
         WHERE EXISTS (SELECT 1 FROM invoice_lines x JOIN artworks a ON a.id = x.artwork_id
                        WHERE x.invoice_id = NEW.id AND a.is_resale AND a.is_original
                          AND a.category IN ('painting','sculpture','drawing') AND x.taxable_minor > legal_limit('resale_share_above'));
    END IF;
    RETURN NEW;
END $function$;
