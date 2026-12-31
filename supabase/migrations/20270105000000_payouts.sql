-- Artist settlements and payouts (S-FIN-01; bible §16.4, §6.7, §26.3 section 3).
-- What a consigned sale owes its owner is worked out in one place, the consigned_sales view; statements copy it and never change.
INSERT INTO permissions (key, description) VALUES ('finance.bank.approve', 'Approve a change of the bank account an artist is paid into');
INSERT INTO role_permissions (role_id, permission_key, mode, scope)
SELECT r.id, 'finance.bank.approve', 'allow', r.default_scope FROM roles r WHERE r.tenant_id IS NULL AND r.code = 'OWN';

-- Where someone is paid. A row is never edited: a change is a new row that someone else approves.
CREATE TABLE payout_accounts (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    artist_id uuid,
    contact_id uuid,
    holder_name text NOT NULL,
    number_enc bytea NOT NULL,            -- sealed by the API, like the PAN
    number_last4 text NOT NULL CHECK (length(number_last4) = 4),
    ifsc text NOT NULL CHECK (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
    pan_enc bytea,
    created_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    approved_by uuid REFERENCES users,
    approved_at timestamptz,
    UNIQUE (tenant_id, id),
    CHECK (num_nonnulls(artist_id, contact_id) = 1),
    CHECK ((approved_by IS NULL) = (approved_at IS NULL)),
    FOREIGN KEY (tenant_id, artist_id) REFERENCES artists (tenant_id, id),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id)
);
CREATE INDEX payout_accounts_payee_ix ON payout_accounts (tenant_id, (coalesce(artist_id, contact_id)));

-- One statement and its one payment.
CREATE TABLE payouts (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    number text NOT NULL,
    artist_id uuid,
    contact_id uuid,
    payee_name text NOT NULL,             -- the two sides as printed, like on an invoice
    payee_address text,
    payee_email text,
    gallery_name text NOT NULL,
    gallery_address text,
    gstin text,
    account_id uuid,                      -- NULL: paid by cheque
    share_minor bigint NOT NULL,          -- shares of sales, less those given back
    adjust_minor bigint NOT NULL,         -- agreed deductions (negative) and additions
    tds_bps int NOT NULL DEFAULT 0 CHECK (tds_bps BETWEEN 0 AND 10000),
    tds_section text,
    tds_minor bigint NOT NULL DEFAULT 0 CHECK (tds_minor >= 0),
    net_minor bigint NOT NULL GENERATED ALWAYS AS (share_minor + adjust_minor - tds_minor) STORED,
    status text NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared','released','paid','cancelled')),
    prepared_by uuid NOT NULL REFERENCES users,
    prepared_at timestamptz NOT NULL DEFAULT now(),
    released_by uuid REFERENCES users,
    released_at timestamptz,
    paid_on date,
    method text CHECK (method IN ('upi','netbanking','bank_transfer','cheque')), -- not cash: the expense would not count for income tax
    reference text,
    cancelled_reason text,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, number),
    CHECK (num_nonnulls(artist_id, contact_id) = 1),
    CHECK (share_minor + adjust_minor - tds_minor > 0),
    CHECK (tds_minor = 0 OR tds_section IS NOT NULL),
    CHECK (status NOT IN ('released','paid') OR released_by IS NOT NULL),
    CHECK ((status = 'paid') = (paid_on IS NOT NULL AND method IS NOT NULL AND reference IS NOT NULL)),
    CHECK ((status = 'cancelled') = (cancelled_reason IS NOT NULL)),
    CHECK (account_id IS NOT NULL OR method IS NULL OR method = 'cheque'),
    FOREIGN KEY (tenant_id, artist_id) REFERENCES artists (tenant_id, id),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id),
    FOREIGN KEY (tenant_id, account_id) REFERENCES payout_accounts (tenant_id, id)
);
CREATE INDEX payouts_payee_ix ON payouts (tenant_id, (coalesce(artist_id, contact_id)));

CREATE TABLE payout_items (
    tenant_id uuid NOT NULL,
    payout_id uuid NOT NULL,
    position int NOT NULL,
    kind text NOT NULL CHECK (kind IN ('sale','reversal','adjustment')),
    line_id uuid,
    description text NOT NULL,
    invoice text,
    sold_on date,
    agreement text,
    price_minor bigint,                   -- before GST and discount
    discount_minor bigint,
    base_minor bigint,                    -- what the share is worked out on
    share_bps int,
    amount_minor bigint NOT NULL,
    PRIMARY KEY (payout_id, position),
    CHECK ((kind = 'adjustment') = (line_id IS NULL)),
    CHECK (kind <> 'adjustment' OR amount_minor <> 0),
    FOREIGN KEY (tenant_id, payout_id) REFERENCES payouts (tenant_id, id)
);
ALTER TABLE invoice_lines ADD UNIQUE (tenant_id, id);
ALTER TABLE payout_items ADD FOREIGN KEY (tenant_id, line_id) REFERENCES invoice_lines (tenant_id, id);
CREATE INDEX payout_items_line_ix ON payout_items (line_id);

-- What the gallery adds to a consigned sale: a dispute, and that people were told it is due.
CREATE TABLE payout_lines (
    line_id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    held_reason text,
    held_by uuid REFERENCES users,
    held_at timestamptz,
    notified_at timestamptz,
    CHECK (num_nonnulls(held_reason, held_by, held_at) IN (0, 3)),
    FOREIGN KEY (tenant_id, line_id) REFERENCES invoice_lines (tenant_id, id)
);

-- §16.4 round_half_even(base * bps / 10000), exact at any size.
CREATE FUNCTION share_of(p_base bigint, p_bps int) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
    SELECT (q + CASE WHEN r > 5000 OR r = 5000 AND q % 2 = 1 THEN 1 ELSE 0 END)::bigint
      FROM (SELECT div(p_base::numeric * p_bps, 10000) AS q, mod(p_base::numeric * p_bps, 10000) AS r) x
$$;

-- Every sale of a consigned work, what it owes the owner and why it is or is not paid yet.
-- A discount is borne by both ("shared": the base is the price after it) or by the gallery alone (the price before it).
CREATE VIEW consigned_sales WITH (security_invoker = true) AS
    SELECT x.*, share_of(x.base_minor, x.share_bps) AS share_minor,
           CASE WHEN x.stated AND x.invoice_status <> 'paid' THEN -x.stated_minor ELSE share_of(x.base_minor, x.share_bps) END AS amount_minor,
           CASE WHEN x.preparing THEN 'stated'
                WHEN x.stated THEN CASE WHEN x.invoice_status = 'paid' THEN 'settled' ELSE 'reversal' END
                WHEN x.invoice_status = 'cancelled' THEN 'cancelled'
                WHEN x.held_reason IS NOT NULL THEN 'held'
                WHEN x.invoice_status <> 'paid' THEN 'unpaid'
                WHEN x.due_on > (now() AT TIME ZONE 'Asia/Kolkata')::date THEN 'window'
                ELSE 'due' END AS state
      FROM (SELECT l.tenant_id, l.id AS line_id, l.invoice_id, l.artwork_id, i.number AS invoice, i.status AS invoice_status, (i.issued_at AT TIME ZONE 'Asia/Kolkata')::date AS sold_on, l.description,
                   c.id AS consignment_id, c.reference AS agreement, coalesce(c.artist_id, k.merged_into, k.id) AS payee_id,
                   l.qty * l.unit_minor AS price_minor, l.discount_minor,
                   l.qty * l.unit_minor - CASE WHEN c.terms ->> 'discount' = 'gallery' THEN 0 ELSE l.discount_minor END AS base_minor,
                   coalesce(n.artist_share_bps, c.artist_share_bps) AS share_bps, d.due_on, d.due_on + (c.terms ->> 'pay_days')::int AS pay_by, h.held_reason, h.notified_at,
                   s.stated, s.stated_minor, s.preparing
              FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id JOIN consignments c ON c.id = l.consignment_id LEFT JOIN contacts k ON k.id = c.contact_id
              LEFT JOIN consignment_items n ON n.consignment_id = c.id AND n.artwork_id = l.artwork_id
              LEFT JOIN payout_lines h ON h.line_id = l.id
              LEFT JOIN LATERAL (SELECT max(p.received_on) + (c.terms ->> 'return_days')::int AS due_on FROM payments p WHERE p.invoice_id = i.id AND p.status = 'captured') d ON i.status = 'paid'
              CROSS JOIN LATERAL (SELECT coalesce(sum(t.amount_minor), 0)::bigint AS stated_minor, count(*) FILTER (WHERE t.kind = 'sale') > count(*) FILTER (WHERE t.kind = 'reversal') AS stated,
                                         coalesce(bool_or(o.status = 'prepared'), false) AS preparing
                                    FROM payout_items t JOIN payouts o ON o.id = t.payout_id WHERE t.line_id = l.id AND o.status <> 'cancelled') s
             WHERE i.kind = 'tax_invoice' AND i.status <> 'draft') x;

-- A line goes on a statement once, for what the view says at that moment.
CREATE FUNCTION guard_payout_item() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s record;
BEGIN
    IF (SELECT status FROM payouts WHERE id = NEW.payout_id) <> 'prepared' THEN RAISE EXCEPTION 'statement_is_fixed' USING ERRCODE = 'check_violation'; END IF;
    IF NEW.kind = 'adjustment' THEN RETURN NEW; END IF;
    -- Waits for a refund, a credit note or another statement that is being made for the same sale.
    PERFORM 1 FROM invoices WHERE id = (SELECT invoice_id FROM invoice_lines WHERE id = NEW.line_id) FOR UPDATE;
    SELECT v.state, v.amount_minor, v.payee_id INTO s FROM consigned_sales v WHERE v.line_id = NEW.line_id;
    IF s.state IS DISTINCT FROM (CASE NEW.kind WHEN 'sale' THEN 'due' ELSE 'reversal' END) OR s.amount_minor <> NEW.amount_minor
       OR s.payee_id IS DISTINCT FROM (SELECT coalesce(artist_id, contact_id) FROM payouts WHERE id = NEW.payout_id) THEN
        RAISE EXCEPTION 'sale_not_due' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER payout_items_guard BEFORE INSERT ON payout_items FOR EACH ROW EXECUTE FUNCTION guard_payout_item();

CREATE FUNCTION guard_payout_total() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_payout uuid := CASE WHEN TG_TABLE_NAME = 'payouts' THEN (to_jsonb(NEW) ->> 'id')::uuid ELSE (to_jsonb(NEW) ->> 'payout_id')::uuid END;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM payouts p, LATERAL (SELECT coalesce(sum(amount_minor) FILTER (WHERE kind <> 'adjustment'), 0) AS share, coalesce(sum(amount_minor) FILTER (WHERE kind = 'adjustment'), 0) AS adjust
                                                       FROM payout_items WHERE payout_id = p.id) t WHERE p.id = v_payout AND p.share_minor = t.share AND p.adjust_minor = t.adjust) THEN
        RAISE EXCEPTION 'totals_do_not_match_lines' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER payouts_total AFTER INSERT ON payouts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_payout_total();
CREATE CONSTRAINT TRIGGER payout_items_total AFTER INSERT ON payout_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_payout_total();

CREATE FUNCTION guard_payout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT (OLD.status = 'prepared' AND NEW.status IN ('released','cancelled') OR OLD.status = 'released' AND NEW.status IN ('paid','cancelled')) THEN
        RAISE EXCEPTION 'statement_is_fixed' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'released' THEN
        PERFORM 1 FROM invoices WHERE id IN (SELECT l.invoice_id FROM payout_items t JOIN invoice_lines l ON l.id = t.line_id WHERE t.payout_id = NEW.id) ORDER BY id FOR UPDATE;
        IF EXISTS (SELECT 1 FROM payout_items t JOIN consigned_sales v ON v.line_id = t.line_id WHERE t.payout_id = NEW.id
                    AND (t.kind = 'sale' AND (v.invoice_status <> 'paid' OR v.held_reason IS NOT NULL) OR t.kind = 'reversal' AND v.invoice_status = 'paid')) THEN
            RAISE EXCEPTION 'statement_out_of_date' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER payouts_guard BEFORE UPDATE ON payouts FOR EACH ROW EXECUTE FUNCTION guard_payout();

-- The ledger: what consigned works cost the gallery, and tax kept back for the government.
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_account_check, DROP CONSTRAINT ledger_entries_source_check,
    ADD CONSTRAINT ledger_entries_account_check CHECK (account IN ('receivable','sales','cgst','sgst','igst','cash','bank','artist_share','tds_payable')),
    ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('invoice','payment','refund','payout'));

-- Sales that fell due since people were last told, by gallery and payee.
CREATE FUNCTION newly_due_payouts() RETURNS TABLE (tenant_id uuid, payee_id uuid, line_ids uuid[]) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT v.tenant_id, v.payee_id, array_agg(v.line_id) FROM public.consigned_sales v WHERE v.state = 'due' AND v.notified_at IS NULL GROUP BY 1, 2 LIMIT 100
$$;
REVOKE ALL ON FUNCTION newly_due_payouts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION newly_due_payouts() TO app;

DO $$ DECLARE t text; BEGIN
    FOREACH t IN ARRAY ARRAY['payout_accounts','payouts','payout_items','payout_lines'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
        EXECUTE format('GRANT SELECT, INSERT ON %I TO app', t);
    END LOOP;
END $$;
GRANT SELECT ON consigned_sales TO app;
GRANT UPDATE ON payout_lines TO app;
-- Statements are immutable; only their way to the bank is added.
GRANT UPDATE (approved_by, approved_at) ON payout_accounts TO app;
GRANT UPDATE (status, released_by, released_at, paid_on, method, reference, cancelled_reason) ON payouts TO app;
