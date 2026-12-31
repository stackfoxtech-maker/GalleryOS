-- Consignment agreements (S-CSG-01, S-CSG-02; bible §16.4, §26.3 section 3).
-- Beyond the bible: a private owner can consign too (contact_id), the wording each party signed is kept word for word
-- with its hash, and a change after signing is a new agreement that replaces the old one (amends_id).
CREATE TABLE consignments (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    reference text NOT NULL,
    artist_id uuid,
    contact_id uuid,
    party_name text NOT NULL,
    party_email text,
    party_address text,
    starts_on date NOT NULL,
    ends_on date,
    artist_share_bps int NOT NULL CHECK (artist_share_bps BETWEEN 0 AND 10000),
    terms jsonb NOT NULL,                 -- {discount, return_days, pay_days, clauses}
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','declined','signed','replaced','ended')),
    version int NOT NULL DEFAULT 1,       -- of the wording: a link to an older one stops working
    document text,                        -- JSON, exactly as shown to the signer
    document_sha256 bytea,
    sent_by uuid REFERENCES users,
    sent_at timestamptz,
    signed_at timestamptz,
    signed_name text,
    signed_method text CHECK (signed_method IN ('link','paper')),
    decline_reason text,
    ended_at timestamptz,
    ended_reason text,
    amends_id uuid,
    reminded_days int,
    created_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, reference),
    FOREIGN KEY (tenant_id, artist_id) REFERENCES artists (tenant_id, id),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id),
    FOREIGN KEY (tenant_id, amends_id) REFERENCES consignments (tenant_id, id),
    CHECK (num_nonnulls(artist_id, contact_id) = 1),
    CHECK (ends_on IS NULL OR ends_on >= starts_on),
    CHECK ((status IN ('draft')) = (document IS NULL)),
    CHECK ((document IS NULL) = (document_sha256 IS NULL)),
    CHECK ((status IN ('signed','replaced','ended')) = (signed_at IS NOT NULL)),
    CHECK ((signed_at IS NULL) = (signed_name IS NULL) AND (signed_at IS NULL) = (signed_method IS NULL)),
    CHECK ((status IN ('ended','replaced')) = (ended_at IS NOT NULL))
);

CREATE TABLE consignment_items (
    tenant_id uuid NOT NULL,
    consignment_id uuid NOT NULL,
    artwork_id uuid NOT NULL,
    agreed_price_minor bigint CHECK (agreed_price_minor >= 0),
    artist_share_bps int CHECK (artist_share_bps BETWEEN 0 AND 10000), -- NULL: the agreement's
    returned_on date,
    PRIMARY KEY (consignment_id, artwork_id),
    FOREIGN KEY (tenant_id, consignment_id) REFERENCES consignments (tenant_id, id),
    FOREIGN KEY (tenant_id, artwork_id) REFERENCES artworks (tenant_id, id)
);
CREATE INDEX consignment_items_artwork_ix ON consignment_items (artwork_id);

-- The agreement that covers a work on a day, if any.
CREATE FUNCTION active_agreement(p_artwork uuid, p_day date DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT c.id FROM consignment_items i JOIN consignments c ON c.id = i.consignment_id
     WHERE i.artwork_id = p_artwork AND i.returned_on IS NULL AND c.status = 'signed' AND daterange(c.starts_on, c.ends_on, '[]') @> p_day LIMIT 1
$$;

-- What was sent is what gets signed, and what was signed stays.
CREATE FUNCTION guard_consignment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_free text[] := '{status,ended_at,ended_reason,reminded_days}';
BEGIN
    IF OLD.status IN ('ended','replaced') THEN RAISE EXCEPTION 'agreement_is_closed' USING ERRCODE = 'check_violation'; END IF;
    IF OLD.status = 'signed' THEN
        IF NEW.status NOT IN ('signed','ended','replaced') THEN RAISE EXCEPTION 'agreement_is_signed' USING ERRCODE = 'check_violation'; END IF;
    ELSIF OLD.status IN ('sent','declined') THEN
        v_free := v_free || '{signed_at,signed_name,signed_method,decline_reason}'::text[];
        -- Taking it back to change it makes a new version.
        IF NEW.status = 'draft' THEN
            IF NEW.version <= OLD.version THEN RAISE EXCEPTION 'agreement_needs_new_version' USING ERRCODE = 'check_violation'; END IF;
            v_free := v_free || '{version,document,document_sha256,sent_by,sent_at}'::text[];
        END IF;
    ELSE RETURN NEW;
    END IF;
    IF (to_jsonb(NEW) - v_free) <> (to_jsonb(OLD) - v_free) THEN RAISE EXCEPTION 'agreement_is_fixed' USING ERRCODE = 'check_violation'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER consignments_guard BEFORE UPDATE ON consignments FOR EACH ROW EXECUTE FUNCTION guard_consignment();

CREATE FUNCTION guard_consignment_item() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_status text;
BEGIN
    SELECT status INTO v_status FROM consignments WHERE id = coalesce(NEW.consignment_id, OLD.consignment_id);
    IF v_status <> 'draft' THEN
        -- Only its return is still to be recorded, once.
        IF TG_OP <> 'UPDATE' OR OLD.returned_on IS NOT NULL OR v_status NOT IN ('signed','ended') OR (to_jsonb(NEW) - 'returned_on') <> (to_jsonb(OLD) - 'returned_on') THEN
            RAISE EXCEPTION 'agreement_is_fixed' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN coalesce(NEW, OLD);
END $$;
CREATE TRIGGER consignment_items_guard BEFORE INSERT OR UPDATE OR DELETE ON consignment_items FOR EACH ROW EXECUTE FUNCTION guard_consignment_item();

-- A draft made by mistake can go.
CREATE FUNCTION guard_consignment_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status <> 'draft' THEN RAISE EXCEPTION 'agreement_is_fixed' USING ERRCODE = 'check_violation'; END IF;
    RETURN OLD;
END $$;
CREATE TRIGGER consignments_delete BEFORE DELETE ON consignments FOR EACH ROW EXECUTE FUNCTION guard_consignment_delete();

-- A work is on one signed agreement at a time.
CREATE FUNCTION one_agreement_per_work() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_other text;
BEGIN
    PERFORM 1 FROM artworks WHERE id IN (SELECT artwork_id FROM consignment_items WHERE consignment_id = NEW.id) ORDER BY id FOR UPDATE;
    SELECT a.title || ' is on ' || c.reference INTO v_other
      FROM consignment_items mine JOIN consignment_items i ON i.artwork_id = mine.artwork_id AND i.consignment_id <> mine.consignment_id AND i.returned_on IS NULL
      JOIN consignments c ON c.id = i.consignment_id AND c.status = 'signed' JOIN artworks a ON a.id = mine.artwork_id
     WHERE mine.consignment_id = NEW.id AND daterange(c.starts_on, c.ends_on, '[]') && daterange(NEW.starts_on, NEW.ends_on, '[]') LIMIT 1;
    IF FOUND THEN RAISE EXCEPTION 'work_on_another_agreement' USING ERRCODE = 'check_violation', DETAIL = v_other; END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER consignments_one_per_work AFTER UPDATE ON consignments FOR EACH ROW WHEN (NEW.status = 'signed' AND OLD.status <> 'signed') EXECUTE FUNCTION one_agreement_per_work();

-- S-CSG-01: no consigned work is sold without an active agreement. The invoice remembers which one, for the payout.
ALTER TABLE invoice_lines ADD COLUMN consignment_id uuid, ADD FOREIGN KEY (tenant_id, consignment_id) REFERENCES consignments (tenant_id, id);
CREATE FUNCTION guard_consigned_sale() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM invoice_lines l JOIN artworks a ON a.id = l.artwork_id
                WHERE l.invoice_id = NEW.id AND a.ownership = 'consigned' AND l.consignment_id IS DISTINCT FROM active_agreement(a.id)
                   OR l.invoice_id = NEW.id AND a.ownership = 'consigned' AND l.consignment_id IS NULL) THEN
        RAISE EXCEPTION 'no_active_agreement' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER invoices_consigned_sale BEFORE UPDATE ON invoices FOR EACH ROW
    WHEN (NEW.kind = 'tax_invoice' AND OLD.status = 'draft' AND NEW.status = 'issued') EXECUTE FUNCTION guard_consigned_sale();

-- The signing link names only the agreement; the API checks the link's seal before it asks this.
CREATE FUNCTION agreement_gallery(p_id uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT tenant_id FROM public.consignments WHERE id = p_id
$$;
-- Agreements to remind about: 60, 30 and 7 days before the end, once each, unless nothing is left or a renewal is signed.
CREATE FUNCTION expiring_agreements() RETURNS TABLE (tenant_id uuid, consignment_id uuid, days int) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT c.tenant_id, c.id, b.days FROM public.consignments c
     CROSS JOIN LATERAL (SELECT min(d) AS days FROM unnest(ARRAY[7,30,60]) d WHERE c.ends_on - (now() AT TIME ZONE 'Asia/Kolkata')::date <= d) b
     WHERE c.status = 'signed' AND c.ends_on >= (now() AT TIME ZONE 'Asia/Kolkata')::date AND b.days IS NOT NULL AND (c.reminded_days IS NULL OR c.reminded_days > b.days)
       AND EXISTS (SELECT 1 FROM public.consignment_items i WHERE i.consignment_id = c.id AND i.returned_on IS NULL)
       AND NOT EXISTS (SELECT 1 FROM public.consignments n WHERE n.amends_id = c.id AND n.status = 'signed')
     ORDER BY c.ends_on LIMIT 100
$$;
REVOKE ALL ON FUNCTION agreement_gallery(uuid), expiring_agreements() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION agreement_gallery(uuid), expiring_agreements() TO app;

DO $$ DECLARE t text; BEGIN
    FOREACH t IN ARRAY ARRAY['consignments','consignment_items'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I TO app', t);
    END LOOP;
END $$;
GRANT DELETE ON consignments, consignment_items TO app;
