-- Offers (CRM-002, S-SAL-01): what a collector offers for a work, the counter-offers, and how it ended. An offer agreed
-- to becomes a hold and then an invoice at that price.

CREATE TABLE offers (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    artwork_id uuid NOT NULL,
    edition_id uuid,                              -- when it is about one copy
    contact_id uuid NOT NULL,
    owner_id uuid NOT NULL REFERENCES users,
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','declined','expired')),
    amount_minor bigint NOT NULL CHECK (amount_minor > 0),   -- the last amount named, before GST like the work's price
    currency char(3) NOT NULL,
    from_gallery boolean NOT NULL,                -- who named it; the other side answers
    expires_at timestamptz NOT NULL,
    expiring_notified_at timestamptz,
    closed_at timestamptz,
    invoice_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((status = 'open') = (closed_at IS NULL)),
    CHECK (invoice_id IS NULL OR status = 'accepted'),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, artwork_id) REFERENCES artworks (tenant_id, id),
    FOREIGN KEY (tenant_id, edition_id) REFERENCES editions (tenant_id, id),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices (tenant_id, id) ON DELETE SET NULL (invoice_id)
);
CREATE INDEX offers_tenant_ix ON offers (tenant_id, status);
CREATE INDEX offers_artwork_ix ON offers (artwork_id);
CREATE INDEX offers_contact_ix ON offers (contact_id);
CREATE INDEX offers_invoice_ix ON offers (invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX offers_due_ix ON offers (expires_at) WHERE status = 'open';

-- Every step, never changed afterwards. By id, which is time-ordered.
CREATE TABLE offer_moves (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    offer_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('offer','counter','accept','decline','expire')),
    from_gallery boolean,                         -- null: it ran out
    amount_minor bigint NOT NULL,
    note text,
    user_id uuid REFERENCES users,                -- who wrote it down; null: it ran out
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((kind = 'expire') = (user_id IS NULL) AND (kind = 'expire') = (from_gallery IS NULL)),
    FOREIGN KEY (tenant_id, offer_id) REFERENCES offers (tenant_id, id)
);
CREATE INDEX offer_moves_offer_ix ON offer_moves (offer_id, id);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['offers','offer_moves'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
    END LOOP;
END $$;
GRANT SELECT, INSERT ON offers, offer_moves TO app;
GRANT UPDATE (status, amount_minor, from_gallery, expires_at, expiring_notified_at, closed_at, invoice_id, contact_id) ON offers TO app;
GRANT SELECT ON offers, offer_moves TO app_worker, app_platform;

-- What was agreed or refused stays as it was; only its document and, when contacts are merged, its contact may change.
CREATE FUNCTION guard_offer() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF OLD.status <> 'open' AND (NEW.status, NEW.amount_minor, NEW.from_gallery, NEW.expires_at, NEW.closed_at)
        IS DISTINCT FROM (OLD.status, OLD.amount_minor, OLD.from_gallery, OLD.expires_at, OLD.closed_at) THEN
        RAISE EXCEPTION 'a closed offer cannot change' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER offers_guard BEFORE UPDATE ON offers FOR EACH ROW EXECUTE FUNCTION guard_offer();

-- As due_holds: those that ran out, or do within a day and have had no reminder. One made for a day or less gets none.
CREATE FUNCTION due_offers() RETURNS TABLE (tenant_id uuid, offer_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT o.tenant_id, o.id FROM public.offers o
     WHERE o.status = 'open'
       AND (o.expires_at <= now() OR (o.expires_at <= now() + interval '1 day' AND o.expiring_notified_at IS NULL AND o.expires_at - o.created_at > interval '1 day'))
     ORDER BY o.expires_at LIMIT 100
$$;
REVOKE ALL ON FUNCTION due_offers(), guard_offer() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION due_offers() TO app;

-- Support sees offers with contacts and holds.
INSERT INTO support_scopes (scope, permission_key) VALUES ('people', 'sales.offer.write');

-- As before, and their offers: open ones end, and the notes go.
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
