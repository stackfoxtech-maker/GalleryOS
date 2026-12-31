-- S-CAT-04, CTG-001, 002, 005, 006: price lists, tear sheets, certificates and checklists. Each is frozen as it was made.
CREATE TABLE publications (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants (id),
    kind text NOT NULL CHECK (kind IN ('price_list','tear_sheet','certificate','checklist')),
    title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    contact_id uuid,
    document text NOT NULL,
    document_sha256 bytea NOT NULL,
    created_by uuid NOT NULL REFERENCES users (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    -- The address the link went to, and how long it works.
    sent_to text,
    link_until timestamptz,
    withdrawn_at timestamptz,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id),
    CHECK ((sent_to IS NULL) = (link_until IS NULL)),
    CHECK (sent_to IS NULL OR contact_id IS NOT NULL),
    CHECK (withdrawn_at IS NULL OR sent_to IS NOT NULL)
);
CREATE INDEX publications_contact_ix ON publications (tenant_id, contact_id) WHERE contact_id IS NOT NULL;
CREATE INDEX publications_list_ix ON publications (tenant_id, id DESC);
ALTER TABLE publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE publications FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON publications USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
-- Frozen: the only thing that ever changes is that the link stops working.
GRANT SELECT, INSERT, UPDATE (withdrawn_at) ON publications TO app;

-- For the person with the link, who has no account; the API checks the link's seal first.
CREATE FUNCTION shared_publication(p_id uuid) RETURNS TABLE (title text, document text, link_until timestamptz, open boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT p.title, p.document, p.link_until, p.withdrawn_at IS NULL AND p.link_until > now() AND t.status <> 'closed'
      FROM public.publications p JOIN public.tenants t ON t.id = p.tenant_id WHERE p.id = p_id AND p.sent_to IS NOT NULL
$$;

-- What galleries sent to me, for the copy of my data.
CREATE FUNCTION my_documents() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT jsonb_agg(jsonb_build_object('gallery', n.name, 'kind', p.kind, 'title', p.title, 'sent_to', p.sent_to, 'at', p.created_at) ORDER BY p.created_at)
      FROM public.contacts c JOIN public.tenants n ON n.id = c.tenant_id JOIN public.publications p ON p.contact_id = ANY (public.contact_records(c.id)) WHERE c.user_id = public.app_user() AND p.sent_to IS NOT NULL
$$;

-- As before, and their price lists and other documents.
CREATE OR REPLACE FUNCTION wipe_contact(p_ids uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_threads uuid[] := ARRAY(SELECT id FROM public.threads WHERE contact_id = ANY (p_ids)); v_messages uuid[] := ARRAY(SELECT id FROM public.messages WHERE thread_id = ANY (v_threads));
BEGIN
    UPDATE public.enquiries SET message = 'Deleted at the person''s request.', sender_name = NULL, sender_email = NULL, sender_phone = NULL, message_id = NULL
     WHERE contact_id = ANY (p_ids) AND (message_id IS NOT NULL OR message <> 'Deleted at the person''s request.');
    DELETE FROM public.message_files WHERE message_id = ANY (v_messages);
    DELETE FROM public.messages WHERE id = ANY (v_messages);
    DELETE FROM public.content_limits WHERE target_type = 'message' AND target_id = ANY (v_messages);
    DELETE FROM public.threads WHERE id = ANY (v_threads);
    DELETE FROM public.activities WHERE contact_id = ANY (p_ids);
    DELETE FROM public.waitlist WHERE contact_id = ANY (p_ids);
    DELETE FROM public.publications WHERE contact_id = ANY (p_ids);
    UPDATE public.holds SET note = NULL WHERE contact_id = ANY (p_ids) AND note IS NOT NULL;
    UPDATE public.invoices SET buyer_name = 'Deleted contact', buyer_address = NULL, buyer_gstin = NULL, buyer_tax_id_kind = NULL, buyer_tax_id_enc = NULL
     WHERE contact_id = ANY (p_ids) AND status = 'draft' AND buyer_name <> 'Deleted contact';
    UPDATE public.consignments SET party_name = 'Deleted contact', party_email = NULL, party_address = NULL WHERE contact_id = ANY (p_ids) AND status = 'draft' AND party_name <> 'Deleted contact';
    UPDATE public.audit_log SET diff = '{"erased": true}' WHERE entity_id = ANY (p_ids) AND entity = 'contact' AND diff IS NOT NULL AND diff <> '{"erased": true}';
    UPDATE public.contacts SET budget_band = NULL, tags = '{}', interests = '{}', advisor_id = NULL
     WHERE id = ANY (p_ids) AND (budget_band IS NOT NULL OR tags <> '{}' OR interests <> '{}' OR advisor_id IS NOT NULL);
    IF NOT EXISTS (SELECT 1 FROM public.contact_kept(p_ids)) THEN
        DELETE FROM public.payout_accounts a WHERE a.contact_id = ANY (p_ids) AND NOT EXISTS (SELECT 1 FROM public.payouts p WHERE p.account_id = a.id);
        UPDATE public.contacts SET full_name = 'Deleted contact', email = NULL, phone = NULL, tax_id_enc = NULL, user_id = NULL, erased_at = now() WHERE id = ANY (p_ids);
    END IF;
END $$;

REVOKE ALL ON FUNCTION shared_publication(uuid), my_documents() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION shared_publication(uuid), my_documents() TO app;
