-- Files kept with a work, an artist or a contact (PRV-002 "attachments on records in R1"). Sealed by the API; only the gallery sees them.

CREATE TABLE record_files (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    artwork_id uuid,
    artist_id uuid,
    contact_id uuid,
    label text CHECK (length(label) BETWEEN 1 AND 120),
    file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 200),
    mime text NOT NULL CHECK (mime IN ('application/pdf','image/jpeg','image/png')),
    size int NOT NULL,
    data_enc bytea NOT NULL,
    uploaded_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(artwork_id, artist_id, contact_id) = 1),
    FOREIGN KEY (tenant_id, artwork_id) REFERENCES artworks (tenant_id, id),
    FOREIGN KEY (tenant_id, artist_id) REFERENCES artists (tenant_id, id),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id)
);
CREATE INDEX record_files_artwork_ix ON record_files (artwork_id) WHERE artwork_id IS NOT NULL;
CREATE INDEX record_files_artist_ix ON record_files (artist_id) WHERE artist_id IS NOT NULL;
CREATE INDEX record_files_contact_ix ON record_files (contact_id) WHERE contact_id IS NOT NULL;

ALTER TABLE record_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE record_files FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON record_files USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
GRANT SELECT, INSERT, DELETE, UPDATE (contact_id) ON record_files TO app;   -- the contact when two are merged

-- As before, and the files kept with them.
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
    DELETE FROM public.record_files WHERE contact_id = ANY (p_ids);
    UPDATE public.holds SET note = NULL WHERE contact_id = ANY (p_ids) AND note IS NOT NULL;
    UPDATE public.offers SET status = 'declined', closed_at = now() WHERE contact_id = ANY (p_ids) AND status = 'open';
    UPDATE public.offer_moves SET note = NULL WHERE note IS NOT NULL AND offer_id IN (SELECT id FROM public.offers WHERE contact_id = ANY (p_ids));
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
