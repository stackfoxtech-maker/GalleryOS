-- Tax setup (S-SET-03) and invoices (S-SAL-02/03; bible §16.5, §26.3 section 4, §29.3, §29.4).

-- Legal thresholds are effective-dated data, never constants in code (§29.4). An accountant confirms each before launch.
CREATE TABLE legal_limits (
    code text NOT NULL,
    effective_from date NOT NULL,
    value_minor bigint NOT NULL,
    source text NOT NULL,
    PRIMARY KEY (code, effective_from)
);
INSERT INTO legal_limits VALUES
    ('cash_receipt_limit', '2026-04-01', 20000000, 'Income-tax Act 2025 s.186; confirm with CA'),
    ('pan_required_above', '2026-04-01', 20000000, 'Income-tax Rules 2026 r.159; confirm with CA'),
    ('resale_share_above', '2026-04-01', 1000000, 'Copyright Act s.53A; confirm with counsel');

CREATE FUNCTION legal_limit(p_code text) RETURNS bigint LANGUAGE plpgsql STABLE AS $$
DECLARE v bigint;
BEGIN
    SELECT value_minor INTO v FROM legal_limits
     WHERE code = p_code AND effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date
     ORDER BY effective_from DESC LIMIT 1;
    IF v IS NULL THEN RAISE EXCEPTION 'missing legal limit %', p_code; END IF;
    RETURN v;
END $$;

-- GST rates by HSN. Rows without a gallery are suggestions ("confirm with your CA"); a gallery's own rows are the
-- ones it confirmed, and only those tax an invoice. A row is never edited: a change is a new row from a later date.
CREATE TABLE tax_rates (
    id uuid PRIMARY KEY,
    tenant_id uuid REFERENCES tenants,
    hsn text NOT NULL CHECK (hsn ~ '^[0-9]{4,8}$'),
    description text NOT NULL,
    rate_bps int NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000),
    effective_from date NOT NULL,
    confirmed_by uuid REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE NULLS NOT DISTINCT (tenant_id, hsn, effective_from),
    CHECK ((tenant_id IS NULL) = (confirmed_by IS NULL))
);
INSERT INTO tax_rates (id, hsn, description, rate_bps, effective_from) VALUES
    (gen_random_uuid(), '9701', 'Paintings and drawings made by hand', 500, '2025-09-22');

CREATE TABLE tax_settings (
    tenant_id uuid PRIMARY KEY REFERENCES tenants,
    gst_unregistered boolean NOT NULL DEFAULT false,  -- said on purpose, so a forgotten GSTIN never means "no tax"
    discount_limit_bps int NOT NULL DEFAULT 1000 CHECK (discount_limit_bps BETWEEN 0 AND 10000),
    payment_terms_days int NOT NULL DEFAULT 7 CHECK (payment_terms_days BETWEEN 0 AND 365),
    payment_details text,
    lut_number text,                                  -- exports without tax need a letter of undertaking...
    lut_fy text,                                      -- ...for that financial year
    CHECK ((lut_number IS NULL) = (lut_fy IS NULL))
);

-- Documents. Beyond the bible: who sold and who bought are copied in, because an issued document may not change when
-- a contact or an address does; the tax is kept as CGST, SGST and IGST; reference_id ties a credit note to its invoice.
CREATE TABLE invoices (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    contact_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('quote','proforma','tax_invoice','credit_note','debit_note')),
    supply_type text NOT NULL DEFAULT 'domestic' CHECK (supply_type IN ('domestic','export')),
    location_id uuid NOT NULL,
    gstin text,                           -- the seller's; NULL when not registered
    fy text NOT NULL,                     -- '2026-27'
    number text CHECK (length(number) <= 16),  -- allocated only on issue; GST rule 46 allows 16 characters
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','part_paid','paid','cancelled')),
    supplier_name text,
    supplier_address text,
    buyer_name text NOT NULL,
    buyer_address text,
    buyer_gstin text,
    place_of_supply text CHECK (place_of_supply ~ '^[0-9]{2}$'),
    lut_number text,
    currency char(3) NOT NULL DEFAULT 'INR',
    taxable_minor bigint NOT NULL DEFAULT 0,
    cgst_minor bigint NOT NULL DEFAULT 0,
    sgst_minor bigint NOT NULL DEFAULT 0,
    igst_minor bigint NOT NULL DEFAULT 0,
    tax_minor bigint NOT NULL GENERATED ALWAYS AS (cgst_minor + sgst_minor + igst_minor) STORED,
    total_minor bigint NOT NULL GENERATED ALWAYS AS (taxable_minor + cgst_minor + sgst_minor + igst_minor) STORED,
    buyer_tax_id_kind text CHECK (buyer_tax_id_kind IN ('pan','declaration')),
    buyer_tax_id_enc bytea,               -- snapshot at issue
    due_on date,
    terms text,
    payment_details text,
    reference_id uuid,
    created_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    issued_at timestamptz,
    version int NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, id),
    CHECK (status = 'draft' OR (number IS NOT NULL AND issued_at IS NOT NULL AND supplier_name IS NOT NULL)),
    CHECK ((kind IN ('credit_note','debit_note')) <= (reference_id IS NOT NULL)),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id),
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
    FOREIGN KEY (tenant_id, reference_id) REFERENCES invoices (tenant_id, id)
);
CREATE UNIQUE INDEX invoice_number_uq ON invoices (tenant_id, coalesce(gstin, ''), fy, kind, number) WHERE number IS NOT NULL;
CREATE UNIQUE INDEX one_credit_note_per_invoice ON invoices (reference_id) WHERE kind = 'credit_note';
CREATE INDEX invoices_contact_ix ON invoices (tenant_id, contact_id);
CREATE INDEX invoices_status_ix ON invoices (tenant_id, status, id);

CREATE TABLE invoice_lines (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    invoice_id uuid NOT NULL,
    position int NOT NULL,
    artwork_id uuid,
    edition_id uuid,                      -- the copy sold; quotes and proformas name only the work
    description text NOT NULL,
    hsn text,
    qty int NOT NULL DEFAULT 1 CHECK (qty > 0),
    unit_minor bigint NOT NULL CHECK (unit_minor >= 0),
    discount_minor bigint NOT NULL DEFAULT 0 CHECK (discount_minor BETWEEN 0 AND qty * unit_minor),
    tax_rate_bps int,                     -- NULL while the gallery has no confirmed rate for the HSN
    taxable_minor bigint NOT NULL GENERATED ALWAYS AS (qty * unit_minor - discount_minor) STORED,
    cgst_minor bigint NOT NULL DEFAULT 0,
    sgst_minor bigint NOT NULL DEFAULT 0,
    igst_minor bigint NOT NULL DEFAULT 0,
    open_sale boolean NOT NULL DEFAULT false,  -- true on tax invoices until a credit note
    CHECK (edition_id IS NULL OR (artwork_id IS NOT NULL AND qty = 1)),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices (tenant_id, id),
    FOREIGN KEY (tenant_id, artwork_id) REFERENCES artworks (tenant_id, id),
    FOREIGN KEY (tenant_id, edition_id) REFERENCES editions (tenant_id, id)
);
CREATE INDEX invoice_lines_invoice_ix ON invoice_lines (tenant_id, invoice_id, position);
-- INV-R1: one copy cannot be on two open invoices, drafts included.
CREATE UNIQUE INDEX one_open_sale_per_edition ON invoice_lines (edition_id) WHERE open_sale AND edition_id IS NOT NULL;

CREATE TABLE compliance_flags (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    invoice_id uuid NOT NULL,
    code text NOT NULL,                   -- 'resale_share_review'
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','cleared')),
    note text,
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices (tenant_id, id)
);
CREATE INDEX compliance_flags_invoice_ix ON compliance_flags (tenant_id, invoice_id);

-- Allocating a number updates the row, which locks it until the issue commits; a failed issue gives the number back.
CREATE TABLE invoice_series (
    tenant_id uuid NOT NULL REFERENCES tenants,
    gstin text NOT NULL DEFAULT '',
    fy text NOT NULL,
    kind text NOT NULL,
    next_no int NOT NULL DEFAULT 1,
    PRIMARY KEY (tenant_id, gstin, fy, kind)
);

-- Guards in the database (§26.3 section 11) --------------------------------------------------
CREATE FUNCTION guard_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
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
        IF NEW.supply_type = 'export' AND EXISTS (SELECT 1 FROM invoice_lines x JOIN artworks a ON a.id = x.artwork_id
                WHERE x.invoice_id = NEW.id AND a.export_restriction <> 'none') THEN
            RAISE EXCEPTION 'export_blocked' USING ERRCODE = 'check_violation';
        END IF;
        INSERT INTO compliance_flags (id, tenant_id, invoice_id, code)
        SELECT gen_random_uuid(), NEW.tenant_id, NEW.id, 'resale_share_review'
         WHERE EXISTS (SELECT 1 FROM invoice_lines x JOIN artworks a ON a.id = x.artwork_id
                        WHERE x.invoice_id = NEW.id AND a.is_resale AND a.is_original
                          AND a.category IN ('painting','sculpture','drawing') AND x.taxable_minor > legal_limit('resale_share_above'));
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER invoices_guard BEFORE INSERT OR UPDATE OR DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION guard_invoice();

CREATE FUNCTION guard_invoice_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_status text;
BEGIN
    SELECT status INTO v_status FROM invoices WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.invoice_id ELSE NEW.invoice_id END;
    IF TG_OP = 'UPDATE' AND NEW.invoice_id <> OLD.invoice_id THEN
        RAISE EXCEPTION 'line_cannot_move' USING ERRCODE = 'check_violation';
    END IF;
    IF v_status IS DISTINCT FROM 'draft' THEN
        -- after issue the only permitted change is closing the sale on a credit note
        IF TG_OP <> 'UPDATE' OR (to_jsonb(NEW) - '{open_sale,taxable_minor}'::text[]) <> (to_jsonb(OLD) - '{open_sale,taxable_minor}'::text[])
           OR (NEW.open_sale AND NOT OLD.open_sale) THEN
            RAISE EXCEPTION 'issued_invoice_is_immutable' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER invoice_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON invoice_lines FOR EACH ROW EXECUTE FUNCTION guard_invoice_line();

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['tax_rates','tax_settings','invoices','invoice_lines','compliance_flags','invoice_series'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant())'
                       ' WITH CHECK (tenant_id = app_tenant())', t);
    END LOOP;
END $$;
CREATE POLICY suggested_rates ON tax_rates FOR SELECT USING (tenant_id IS NULL);

GRANT SELECT ON legal_limits TO app, app_worker, app_platform;
GRANT SELECT, INSERT, DELETE ON tax_rates TO app;
GRANT SELECT, INSERT, UPDATE ON tax_settings, invoice_series TO app;
GRANT SELECT, INSERT, UPDATE, DELETE ON invoices, invoice_lines TO app;
GRANT SELECT, INSERT ON compliance_flags TO app;
GRANT SELECT ON tax_rates, tax_settings, invoices, invoice_lines, compliance_flags, invoice_series TO app_worker, app_platform;
