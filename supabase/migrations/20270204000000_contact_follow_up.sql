-- S-CRM-02: when to get back to a contact, and why. One date each; tasks and reminders are CRM-015 (release 2).
ALTER TABLE contacts
    ADD COLUMN follow_up_on date,
    ADD COLUMN follow_up_note text CHECK (length(follow_up_note) BETWEEN 1 AND 500),
    ADD CONSTRAINT contacts_follow_up_check CHECK (follow_up_note IS NULL OR follow_up_on IS NOT NULL);
CREATE INDEX contacts_follow_up_ix ON contacts (tenant_id, follow_up_on) WHERE follow_up_on IS NOT NULL;

-- As before, and the follow-up goes too.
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
    UPDATE public.contacts SET budget_band = NULL, tags = '{}', interests = '{}', advisor_id = NULL, follow_up_on = NULL, follow_up_note = NULL
     WHERE id = ANY (p_ids) AND (budget_band IS NOT NULL OR tags <> '{}' OR interests <> '{}' OR advisor_id IS NOT NULL OR follow_up_on IS NOT NULL);
    IF NOT EXISTS (SELECT 1 FROM public.contact_kept(p_ids)) THEN
        DELETE FROM public.payout_accounts a WHERE a.contact_id = ANY (p_ids) AND NOT EXISTS (SELECT 1 FROM public.payouts p WHERE p.account_id = a.id);
        UPDATE public.contacts SET full_name = 'Deleted contact', email = NULL, phone = NULL, tax_id_enc = NULL, user_id = NULL, erased_at = now() WHERE id = ANY (p_ids);
    END IF;
END $$;
