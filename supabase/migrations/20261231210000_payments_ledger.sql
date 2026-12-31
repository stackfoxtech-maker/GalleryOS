-- Payments, receipts, refunds and the ledger (S-SAL-04; bible §16.5, §26.3 section 4, §29.2, §29.4 MG-1).

-- Beyond the bible: the day the money came in (cash limits count per day), the bank's reference, the receipt number, who.
CREATE TABLE payments (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    invoice_id uuid NOT NULL,
    provider text NOT NULL,               -- 'offline' for cash and bank entries
    provider_ref text NOT NULL,           -- their id for it; offline, the form's, so a form sent twice records one payment
    method text NOT NULL CHECK (method IN ('upi','card','netbanking','bank_transfer','cash','cheque')),
    amount_minor bigint NOT NULL CHECK (amount_minor > 0),
    status text NOT NULL CHECK (status IN ('created','authorised','captured','failed','refunded')),
    captured_at timestamptz,
    received_on date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
    reference text,                       -- UTR, cheque number ...
    note text,
    receipt_number text,
    created_by uuid REFERENCES users,     -- NULL: the payment provider told us
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (provider, provider_ref),
    CHECK (status NOT IN ('captured','refunded') OR (captured_at IS NOT NULL AND receipt_number IS NOT NULL)),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices (tenant_id, id)
);
CREATE INDEX payments_invoice_ix ON payments (tenant_id, invoice_id);

CREATE TABLE refunds (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    payment_id uuid NOT NULL,
    amount_minor bigint NOT NULL CHECK (amount_minor > 0),
    method text NOT NULL CHECK (method IN ('upi','card','netbanking','bank_transfer','cash','cheque')),
    refunded_on date NOT NULL,
    reference text,
    reason text NOT NULL,
    request_id uuid NOT NULL UNIQUE,      -- the form's, as provider_ref above
    created_by uuid REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, payment_id) REFERENCES payments (tenant_id, id)
);
CREATE INDEX refunds_payment_ix ON refunds (tenant_id, payment_id);

-- Double entry, append only. Beyond the bible: what the journal is about and the day it counts for.
CREATE TABLE ledger_entries (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    journal_id uuid NOT NULL,
    account text NOT NULL CHECK (account IN ('receivable','sales','cgst','sgst','igst','cash','bank')),
    debit_minor bigint NOT NULL DEFAULT 0 CHECK (debit_minor >= 0),
    credit_minor bigint NOT NULL DEFAULT 0 CHECK (credit_minor >= 0),
    source text NOT NULL CHECK (source IN ('invoice','payment','refund')),
    source_id uuid NOT NULL,
    entry_on date NOT NULL,
    posted_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((debit_minor = 0) <> (credit_minor = 0)),
    UNIQUE (tenant_id, source, source_id, account)  -- one journal per event
);
CREATE INDEX ledger_entries_journal_ix ON ledger_entries (journal_id);
CREATE INDEX ledger_entries_day_ix ON ledger_entries (tenant_id, entry_on);

CREATE FUNCTION guard_journal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    -- NULL (nothing visible) is refused too
    IF (SELECT sum(debit_minor) - sum(credit_minor) FROM ledger_entries WHERE journal_id = NEW.journal_id) IS DISTINCT FROM 0 THEN
        RAISE EXCEPTION 'journal_not_balanced' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ledger_entries_balanced AFTER INSERT ON ledger_entries
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_journal();

-- FIN-007/010: [{label, due_on, amount_minor}], part of the draft and frozen with it on issue.
ALTER TABLE invoices ADD COLUMN schedule jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(schedule) = 'array');

-- What the gallery has been paid for a document and still keeps.
CREATE FUNCTION invoice_paid(p_invoice uuid) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT sum(amount_minor) FROM payments WHERE invoice_id = p_invoice AND status IN ('captured','refunded')), 0)::bigint
         - coalesce((SELECT sum(r.amount_minor) FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE p.invoice_id = p_invoice), 0)::bigint
$$;

CREATE FUNCTION guard_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_invoice invoices; v_contact uuid; v_limit bigint;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF (to_jsonb(NEW) - '{status,captured_at,receipt_number}'::text[]) <> (to_jsonb(OLD) - '{status,captured_at,receipt_number}'::text[])
           OR (OLD.status IN ('captured','refunded') AND (NEW.status NOT IN ('captured','refunded') OR NEW.receipt_number <> OLD.receipt_number OR NEW.captured_at <> OLD.captured_at)) THEN
            RAISE EXCEPTION 'payment_is_immutable' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    IF NEW.status NOT IN ('authorised','captured') OR (TG_OP = 'UPDATE' AND OLD.status IN ('authorised','captured','refunded')) THEN RETURN NEW; END IF;

    SELECT * INTO v_invoice FROM invoices WHERE tenant_id = NEW.tenant_id AND id = NEW.invoice_id FOR UPDATE;
    -- Money taken online has already moved, so it is recorded even when the invoice has changed since.
    IF NEW.provider = 'offline' THEN
        IF v_invoice.kind <> 'tax_invoice' OR v_invoice.status NOT IN ('issued','part_paid') THEN
            RAISE EXCEPTION 'invoice_not_open' USING ERRCODE = 'check_violation';
        END IF;
        IF invoice_paid(NEW.invoice_id) + NEW.amount_minor > v_invoice.total_minor THEN
            RAISE EXCEPTION 'more_than_owed' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    -- MG-1: one buyer's cash in a day, or for one invoice, stays under the legal limit. A refund does not make room.
    -- shortcut: the limit for one event or occasion is not checked, the API must once an invoice can name its fair or show.
    IF NEW.method = 'cash' THEN
        SELECT coalesce(merged_into, id) INTO v_contact FROM contacts WHERE id = v_invoice.contact_id;
        PERFORM pg_advisory_xact_lock(hashtextextended(NEW.tenant_id::text || v_contact::text, 0));
        v_limit := legal_limit('cash_receipt_limit');
        IF NEW.amount_minor + greatest(
             (SELECT coalesce(sum(p.amount_minor), 0) FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN contacts c ON c.id = i.contact_id
               WHERE p.tenant_id = NEW.tenant_id AND coalesce(c.merged_into, c.id) = v_contact AND p.id <> NEW.id
                 AND p.method = 'cash' AND p.status IN ('authorised','captured','refunded') AND p.received_on = NEW.received_on),
             (SELECT coalesce(sum(amount_minor), 0) FROM payments WHERE tenant_id = NEW.tenant_id AND invoice_id = NEW.invoice_id AND id <> NEW.id
                 AND method = 'cash' AND status IN ('authorised','captured','refunded'))) >= v_limit THEN
            RAISE EXCEPTION 'cash_limit' USING ERRCODE = 'check_violation';
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER payments_guard BEFORE INSERT OR UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION guard_payment();

CREATE FUNCTION guard_refund() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v payments;
BEGIN
    SELECT * INTO v FROM payments WHERE tenant_id = NEW.tenant_id AND id = NEW.payment_id FOR UPDATE;
    IF v.status <> 'captured' OR NEW.amount_minor + (SELECT coalesce(sum(amount_minor), 0) FROM refunds WHERE payment_id = NEW.payment_id) > v.amount_minor THEN
        RAISE EXCEPTION 'more_than_paid' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER refunds_guard BEFORE INSERT ON refunds FOR EACH ROW EXECUTE FUNCTION guard_refund();

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['payments','refunds','ledger_entries'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant())'
                       ' WITH CHECK (tenant_id = app_tenant())', t);
    END LOOP;
END $$;

GRANT SELECT, INSERT ON refunds, ledger_entries TO app;
GRANT SELECT, INSERT, UPDATE ON payments TO app;
GRANT SELECT ON payments, refunds, ledger_entries TO app_worker, app_platform;
