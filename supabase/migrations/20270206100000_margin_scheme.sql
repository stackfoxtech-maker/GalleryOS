-- FIN-013: GST on the margin only, for second-hand works the gallery bought and sells itself (CGST Rules, rule 32(5)).
-- Off until the gallery's accountant has agreed (bible §29.3), then chosen line by line.
ALTER TABLE tax_settings ADD COLUMN margin_scheme boolean NOT NULL DEFAULT false;

-- What the gallery paid. With it, GST is charged on the difference; without it, on the whole price.
ALTER TABLE invoice_lines ADD COLUMN purchase_minor bigint CHECK (purchase_minor >= 0),
    ADD CONSTRAINT margin_is_for_one_work CHECK (purchase_minor IS NULL OR (artwork_id IS NOT NULL AND qty = 1)),
    ADD CONSTRAINT margin_is_for_own_works CHECK (purchase_minor IS NULL OR consignment_id IS NULL);

-- What GST is charged on. A loss counts as nothing and is not set off against another sale.
CREATE FUNCTION gst_value(p_taxable bigint, p_purchase bigint) RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT CASE WHEN p_purchase IS NULL THEN p_taxable ELSE greatest(p_taxable - p_purchase, 0) END
$$;
REVOKE ALL ON FUNCTION gst_value(bigint, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION gst_value(bigint, bigint) TO app, app_worker, app_platform, service_role;

-- As before, with what GST is charged on.
CREATE OR REPLACE FUNCTION shared_invoice(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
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
                              'gst_value_minor', public.gst_value(l.taxable_minor, l.purchase_minor),
                              'cgst_minor', l.cgst_minor, 'sgst_minor', l.sgst_minor, 'igst_minor', l.igst_minor) ORDER BY l.position)
                            FROM public.invoice_lines l WHERE l.invoice_id = i.id))) END
      FROM public.invoices i JOIN public.tenants t ON t.id = i.tenant_id
      JOIN public.contacts o ON o.id = i.contact_id JOIN public.contacts c ON c.id = coalesce(o.merged_into, o.id)
      CROSS JOIN LATERAL (SELECT max(n.created_at) AS at FROM public.invoice_notices n WHERE n.invoice_id = i.id AND n.kind <> 'overdue') last
     WHERE i.id = p_id AND i.status <> 'draft' AND last.at IS NOT NULL
$$;
