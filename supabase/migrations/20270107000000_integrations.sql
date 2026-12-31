-- Payment provider connection, payment links and daily reconciliation (S-SET-04, S-SAL-04; bible §29.1 mode A, §29.2, §30).
-- Each gallery connects its own Razorpay account, so buyers' money never passes through ours.

CREATE TABLE integrations (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    provider text NOT NULL CHECK (provider IN ('razorpay')),
    key_id text NOT NULL,
    secret_enc bytea,                     -- sealed; gone once disconnected
    webhook_secret_enc bytea,
    connected_by uuid NOT NULL REFERENCES users,
    connected_at timestamptz NOT NULL DEFAULT now(),
    disconnected_at timestamptz,
    last_ok_at timestamptz,
    last_error text,                      -- of the last call; NULL when it went well
    last_error_at timestamptz,
    key_refused boolean NOT NULL DEFAULT false,
    last_event_at timestamptz,
    bad_signature_at timestamptz,
    reconciled_to date,
    UNIQUE (tenant_id, id),
    CHECK ((disconnected_at IS NULL) = (secret_enc IS NOT NULL) AND (disconnected_at IS NULL OR webhook_secret_enc IS NULL))
);
CREATE UNIQUE INDEX integrations_one_ux ON integrations (tenant_id, provider) WHERE disconnected_at IS NULL;

-- What passed between us and the provider, for people to read. event_id is the provider's: a repeated message finds its row here and stops.
CREATE TABLE integration_log (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    integration_id uuid NOT NULL,
    event_id text,
    ok boolean NOT NULL,
    what text NOT NULL,
    at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (integration_id, event_id),
    FOREIGN KEY (tenant_id, integration_id) REFERENCES integrations (tenant_id, id)
);
CREATE INDEX integration_log_ix ON integration_log (integration_id, at DESC);

CREATE TABLE payment_links (
    id uuid PRIMARY KEY,                  -- also the reference the provider knows it by, so a lost answer can be looked up
    tenant_id uuid NOT NULL,
    invoice_id uuid NOT NULL,
    integration_id uuid NOT NULL,
    provider_ref text,
    url text,
    amount_minor bigint NOT NULL CHECK (amount_minor > 0),
    status text NOT NULL DEFAULT 'creating' CHECK (status IN ('creating','open','paid','cancelled','expired','failed')),
    email_buyer boolean NOT NULL,
    expires_at timestamptz NOT NULL,
    checked_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, provider_ref),
    CHECK (status IN ('creating','failed') OR (provider_ref IS NOT NULL AND url IS NOT NULL)),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices (tenant_id, id),
    FOREIGN KEY (tenant_id, integration_id) REFERENCES integrations (tenant_id, id)
);
-- One at a time, so a buyer cannot pay the same money twice.
CREATE UNIQUE INDEX payment_links_one_ux ON payment_links (invoice_id) WHERE status IN ('creating','open');
CREATE INDEX payment_links_open_ix ON payment_links (integration_id) WHERE status IN ('creating','open');

-- Lines of the provider's settlement reports, and refunds it could not make. 'open' is a task for a person.
CREATE TABLE provider_items (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    integration_id uuid NOT NULL,
    provider_ref text NOT NULL,           -- pay_..., rfnd_..., adj_...
    type text NOT NULL,                   -- payment, refund, transfer, adjustment; ours: refund_failed, refund_extra
    settlement_ref text,
    amount_minor bigint NOT NULL,
    credit_minor bigint NOT NULL DEFAULT 0,
    debit_minor bigint NOT NULL DEFAULT 0,
    tax_minor bigint NOT NULL DEFAULT 0,  -- GST in the provider's fee
    day date NOT NULL,
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','matched','resolved')),
    note text,
    resolved_by uuid REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, type, provider_ref),
    CHECK (status <> 'resolved' OR (note IS NOT NULL AND resolved_by IS NOT NULL)),
    FOREIGN KEY (tenant_id, integration_id) REFERENCES integrations (tenant_id, id)
);
CREATE INDEX provider_items_open_ix ON provider_items (tenant_id) WHERE status = 'open';

-- Unique inside a gallery: one gallery's records must never block another's.
ALTER TABLE payments DROP CONSTRAINT payments_provider_provider_ref_key, ADD UNIQUE (tenant_id, provider, provider_ref);
ALTER TABLE payments DROP CONSTRAINT payments_method_check, ADD CONSTRAINT payments_method_check CHECK (method IN ('upi','card','netbanking','wallet','bank_transfer','cash','cheque'));
ALTER TABLE refunds DROP CONSTRAINT refunds_method_check, ADD CONSTRAINT refunds_method_check CHECK (method IN ('upi','card','netbanking','wallet','bank_transfer','cash','cheque')),
    ADD COLUMN provider_ref text, ADD UNIQUE (tenant_id, provider_ref);

-- Money the provider holds until it settles, its fees, and the GST in them.
ALTER TABLE ledger_entries DROP CONSTRAINT ledger_entries_account_check, DROP CONSTRAINT ledger_entries_source_check,
    ADD CONSTRAINT ledger_entries_account_check CHECK (account IN ('receivable','sales','cgst','sgst','igst','cash','bank','artist_share','tds_payable','gateway','gateway_fees','gateway_gst')),
    ADD CONSTRAINT ledger_entries_source_check CHECK (source IN ('invoice','payment','refund','payout','settlement'));

DO $$ DECLARE t text; BEGIN
    FOREACH t IN ARRAY ARRAY['integrations','integration_log','payment_links','provider_items'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
        EXECUTE format('GRANT SELECT, INSERT ON %I TO app', t);
    END LOOP;
END $$;
GRANT UPDATE (secret_enc, webhook_secret_enc, disconnected_at, last_ok_at, last_error, last_error_at, key_refused, last_event_at, bad_signature_at, reconciled_to) ON integrations TO app;
GRANT UPDATE (provider_ref, url, status, checked_at) ON payment_links TO app;
GRANT UPDATE (status, note, resolved_by) ON provider_items TO app;

-- A message from the provider names only the connection; its gallery and secret come from here. The secret is sealed.
CREATE FUNCTION webhook_connection(p_id uuid) RETURNS TABLE (tenant_id uuid, webhook_secret_enc bytea) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT i.tenant_id, i.webhook_secret_enc FROM public.integrations i WHERE i.id = p_id AND i.disconnected_at IS NULL
$$;
CREATE FUNCTION live_integrations() RETURNS TABLE (id uuid, tenant_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT i.id, i.tenant_id FROM public.integrations i WHERE i.disconnected_at IS NULL ORDER BY i.id
$$;
REVOKE ALL ON FUNCTION webhook_connection(uuid), live_integrations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION webhook_connection(uuid), live_integrations() TO app;
