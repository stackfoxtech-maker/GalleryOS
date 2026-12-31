-- S-SAL-02, FIN-022: what is owed by age, documents sent by email, and reminders to buyers.

-- As before, with its tables named in full, so that functions with an empty search path can use it.
CREATE OR REPLACE FUNCTION invoice_paid(p_invoice uuid) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT sum(amount_minor) FROM public.payments WHERE invoice_id = p_invoice AND status IN ('captured','refunded')), 0)::bigint
         - coalesce((SELECT sum(r.amount_minor) FROM public.refunds r JOIN public.payments p ON p.id = r.payment_id WHERE p.invoice_id = p_invoice), 0)::bigint
$$;

-- What is still owed on each issued invoice, by instalment: money received pays the earliest first.
CREATE VIEW receivable_parts WITH (security_invoker = true) AS
SELECT i.tenant_id, i.id AS invoice_id, p.due_on, least(p.amount, p.upto - x.paid)::bigint AS owed_minor
  FROM invoices i
  CROSS JOIN LATERAL (SELECT invoice_paid(i.id) AS paid) x
  CROSS JOIN LATERAL (
      SELECT (s ->> 'due_on')::date AS due_on, (s ->> 'amount_minor')::bigint AS amount, sum((s ->> 'amount_minor')::bigint) OVER (ORDER BY n) AS upto
        FROM jsonb_array_elements(i.schedule) WITH ORDINALITY e(s, n)
      UNION ALL SELECT i.due_on, i.total_minor, i.total_minor WHERE i.schedule = '[]') p
 WHERE i.kind = 'tax_invoice' AND i.status IN ('issued','part_paid') AND p.upto > x.paid;
REVOKE ALL ON receivable_parts FROM anon, authenticated;
GRANT SELECT ON receivable_parts TO app;

-- Off until the gallery turns it on: these emails go to its customers.
ALTER TABLE tax_settings ADD COLUMN remind_buyers boolean NOT NULL DEFAULT false;

-- What was emailed about a document: a copy or a reminder to the buyer, or word to the gallery that a payment is late.
CREATE TABLE invoice_notices (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants (id),
    invoice_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('copy','reminder','overdue')),
    due_on date, -- the payment that an automatic one is about
    step integer, -- days after it
    created_by uuid REFERENCES users (id), -- NULL: automatic
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices (tenant_id, id),
    CHECK ((created_by IS NULL) = (step IS NOT NULL) AND (step IS NULL) = (due_on IS NULL)),
    UNIQUE (invoice_id, kind, due_on, step)
);
CREATE INDEX invoice_notices_ix ON invoice_notices (invoice_id, created_at DESC);

-- Invoices whose buyer gets no automatic reminders. Apart from the invoice, which never changes once issued.
CREATE TABLE invoice_quiet (
    invoice_id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants (id),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices (tenant_id, id)
);

ALTER TABLE invoice_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_notices FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invoice_notices USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
ALTER TABLE invoice_quiet ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_quiet FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invoice_quiet USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
REVOKE ALL ON invoice_notices, invoice_quiet FROM anon, authenticated;
GRANT SELECT, INSERT ON invoice_notices TO app;
GRANT SELECT, INSERT, DELETE ON invoice_quiet TO app;

-- What to send now. To the buyer 3 days before a payment is due and 1, 7, 14 and 30 days after; to the gallery the day after.
-- A step missed by more than 3 days is left out, so turning reminders on does not write to everyone who is late.
-- One reminder at a time for an invoice, and none within 2 days of another.
CREATE FUNCTION due_notices() RETURNS TABLE (tenant_id uuid, invoice_id uuid, kind text, due_on date, step integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH day AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today),
    late AS (
        SELECT DISTINCT ON (r.invoice_id, k.kind) r.tenant_id, r.invoice_id, k.kind, r.due_on, k.step
          FROM day, public.receivable_parts r
          JOIN public.tenants t ON t.id = r.tenant_id AND t.status NOT IN ('suspended','closed')
          JOIN public.invoices i ON i.id = r.invoice_id
          JOIN public.contacts o ON o.id = i.contact_id JOIN public.contacts c ON c.id = coalesce(o.merged_into, o.id)
          LEFT JOIN public.tax_settings s ON s.tenant_id = r.tenant_id
          CROSS JOIN (VALUES ('overdue', 1), ('reminder', -3), ('reminder', 1), ('reminder', 7), ('reminder', 14), ('reminder', 30)) k(kind, step)
         WHERE r.due_on + k.step BETWEEN day.today - 3 AND day.today
           AND (i.issued_at AT TIME ZONE 'Asia/Kolkata')::date < r.due_on + k.step
           AND (k.kind = 'overdue' OR (s.remind_buyers AND c.email IS NOT NULL AND c.erasure_requested_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM public.invoice_quiet q WHERE q.invoice_id = i.id)
                AND NOT EXISTS (SELECT 1 FROM public.invoice_notices n WHERE n.invoice_id = i.id AND n.kind = 'reminder' AND n.created_at > now() - interval '2 days')))
           AND NOT EXISTS (SELECT 1 FROM public.invoice_notices n WHERE n.invoice_id = i.id AND n.kind = k.kind AND n.due_on = r.due_on AND n.step = k.step)
         ORDER BY r.invoice_id, k.kind, r.due_on, k.step DESC)
    SELECT * FROM late LIMIT 200
$$;

-- An issued document for the buyer, by the private link that was emailed to them. It closes 90 days after the last email.
CREATE FUNCTION shared_invoice(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN last.at + interval '90 days' < now() OR t.status = 'closed' OR c.erasure_requested_at IS NOT NULL OR c.erased_at IS NOT NULL
        THEN jsonb_build_object('gallery', i.supplier_name, 'document', NULL)
        ELSE jsonb_build_object('gallery', i.supplier_name, 'until', last.at + interval '90 days',
            'paid_minor', CASE WHEN i.kind = 'tax_invoice' THEN public.invoice_paid(i.id) END,
            'pay_url', (SELECT l.url FROM public.payment_links l WHERE l.invoice_id = i.id AND l.status = 'open' AND l.expires_at > now()),
            'document', jsonb_build_object(
                'id', i.id, 'kind', i.kind, 'status', i.status, 'supply_type', i.supply_type, 'gstin', i.gstin, 'number', i.number,
                'supplier_name', i.supplier_name, 'supplier_address', i.supplier_address, 'buyer_name', i.buyer_name, 'buyer_address', i.buyer_address,
                'buyer_gstin', i.buyer_gstin, 'place_of_supply', i.place_of_supply, 'lut_number', i.lut_number,
                'taxable_minor', i.taxable_minor, 'cgst_minor', i.cgst_minor, 'sgst_minor', i.sgst_minor, 'igst_minor', i.igst_minor, 'total_minor', i.total_minor,
                'due_on', i.due_on, 'terms', i.terms, 'schedule', i.schedule, 'payment_details', i.payment_details, 'issued_at', i.issued_at,
                'reference_number', (SELECT r.number FROM public.invoices r WHERE r.id = i.reference_id),
                'lines', (SELECT jsonb_agg(jsonb_build_object('id', l.id, 'description', l.description, 'hsn', l.hsn, 'qty', l.qty, 'unit_minor', l.unit_minor,
                              'discount_minor', l.discount_minor, 'tax_rate_bps', l.tax_rate_bps, 'taxable_minor', l.taxable_minor,
                              'cgst_minor', l.cgst_minor, 'sgst_minor', l.sgst_minor, 'igst_minor', l.igst_minor) ORDER BY l.position)
                            FROM public.invoice_lines l WHERE l.invoice_id = i.id))) END
      FROM public.invoices i JOIN public.tenants t ON t.id = i.tenant_id
      JOIN public.contacts o ON o.id = i.contact_id JOIN public.contacts c ON c.id = coalesce(o.merged_into, o.id)
      CROSS JOIN LATERAL (SELECT max(n.created_at) AS at FROM public.invoice_notices n WHERE n.invoice_id = i.id AND n.kind <> 'overdue') last
     WHERE i.id = p_id AND i.status <> 'draft' AND last.at IS NOT NULL
$$;
REVOKE ALL ON FUNCTION due_notices(), shared_invoice(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION due_notices(), shared_invoice(uuid) TO app;
