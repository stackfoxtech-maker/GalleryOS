-- Secure NFC tags (NTAG 424 DNA, ADR 0003). Each tap carries the tag's UID and a counter under a MAC that the
-- API checks; this table holds the registered tags and the last counter seen, so a copied tap fails.
-- The tags' keys are derived from a master key held by the API, so none are stored here.

CREATE TABLE nfc_tags (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL,
    code text NOT NULL,                                  -- the short link written on the tag
    uid text NOT NULL CHECK (uid ~ '^[0-9A-F]{14}$'),    -- 7-byte tag UID, hex
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','retired')),
    last_counter integer NOT NULL DEFAULT -1 CHECK (last_counter BETWEEN -1 AND 16777215),
    last_tap_at timestamptz,
    created_by uuid REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    retired_at timestamptz,
    FOREIGN KEY (tenant_id, code) REFERENCES short_links (tenant_id, code),
    UNIQUE (code, uid),
    CHECK ((status = 'retired') = (retired_at IS NOT NULL))
);
-- A tag peeled off one work could vouch for another, so a retired tag never comes back.
CREATE TRIGGER nfc_tag_retired BEFORE UPDATE ON nfc_tags
    FOR EACH ROW WHEN (OLD.status = 'retired') EXECUTE FUNCTION forbid_change();

-- What the check of a secure tap found. Plain tags and QR scans have none.
ALTER TABLE link_events
    ADD COLUMN nfc_tag_id uuid REFERENCES nfc_tags,
    ADD COLUMN verdict text CHECK (verdict IN ('genuine','replayed','retired','unregistered','invalid')),
    ADD CHECK (verdict IS NULL OR source = 'nfc');

-- A secure tap, after the API has checked its MAC: p_uid is null when the check failed. Like open_short_link()
-- it needs no tenant, records the tap and returns what the story page shows, plus the verdict. The counter
-- only moves forward, in one statement, so two taps racing with the same counter cannot both pass.
CREATE FUNCTION open_nfc_tap(p_code text, p_uid text, p_counter integer, p_is_bot boolean)
RETURNS TABLE (tenant_id uuid, gallery_name text, target_type text, target_id uuid, verdict text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
    l record;
    v_tag uuid;
    v_status text;
    v_verdict text := 'invalid';
BEGIN
    SELECT s.code, s.tenant_id, t.name, s.target_type, s.target_id INTO l
    FROM public.short_links s JOIN public.tenants t ON t.id = s.tenant_id
    WHERE s.code = p_code AND t.status NOT IN ('suspended','closed');
    IF NOT FOUND THEN RETURN; END IF;

    IF p_uid IS NOT NULL THEN
        UPDATE public.nfc_tags n SET last_counter = p_counter, last_tap_at = now()
        WHERE n.code = p_code AND n.uid = p_uid AND n.status = 'active' AND n.last_counter < p_counter
        RETURNING n.id INTO v_tag;
        IF FOUND THEN
            v_verdict := 'genuine';
        ELSE
            SELECT n.id, n.status INTO v_tag, v_status FROM public.nfc_tags n WHERE n.code = p_code AND n.uid = p_uid;
            v_verdict := CASE WHEN NOT FOUND THEN 'unregistered' WHEN v_status = 'retired' THEN 'retired'
                              ELSE 'replayed' END;
        END IF;
    END IF;

    INSERT INTO public.link_events (tenant_id, code, source, is_bot, nfc_tag_id, verdict)
    VALUES (l.tenant_id, l.code, 'nfc', p_is_bot, v_tag, v_verdict);
    RETURN QUERY SELECT l.tenant_id, l.name, l.target_type, l.target_id, v_verdict;
END $$;

ALTER TABLE nfc_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE nfc_tags FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON nfc_tags USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

-- Staff register and retire tags; only open_nfc_tap() moves the counter.
GRANT SELECT, INSERT ON nfc_tags TO app;
GRANT UPDATE (status, retired_at) ON nfc_tags TO app;
GRANT SELECT ON nfc_tags TO app_worker, app_platform;
REVOKE ALL ON FUNCTION open_nfc_tap(text, text, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION open_nfc_tap(text, text, integer, boolean) TO app;
