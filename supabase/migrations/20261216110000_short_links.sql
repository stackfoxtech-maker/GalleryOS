-- Link hub: permanent short links behind QR codes and NFC tags (bible §20.8, §26.3 section 7; ADR 0003).
-- Beyond the bible: targets are limited to records, codes have a fixed format, one link per target, channel
-- and placement, creation is recorded, and scans go to link_events.

CREATE TABLE short_links (
    code text PRIMARY KEY CHECK (code ~ '^[0-9A-HJKMNP-TV-Z]{8}$'), -- printed on labels, so it never changes
    tenant_id uuid NOT NULL REFERENCES tenants,
    target_type text NOT NULL CHECK (target_type IN ('artwork','artist','show','gallery')),
    target_id uuid NOT NULL,
    channel text CHECK (char_length(channel) BETWEEN 1 AND 40),
    placement text CHECK (char_length(placement) BETWEEN 1 AND 40),
    created_by uuid REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, code),
    UNIQUE NULLS NOT DISTINCT (tenant_id, target_type, target_id, channel, placement)
);

CREATE TABLE link_events (    -- append only
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL,
    code text NOT NULL,
    kind text NOT NULL DEFAULT 'scan' CHECK (kind IN ('scan')),
    source text NOT NULL CHECK (source IN ('qr','nfc','direct')),
    is_bot boolean NOT NULL DEFAULT false,
    at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, code) REFERENCES short_links (tenant_id, code)
);
CREATE INDEX link_events_code_ix ON link_events (tenant_id, code, at);

-- Visitors have no tenant, so the public story page goes through this owner-run function. It finds the link,
-- records the scan and returns what the page needs. It replaces the bible's resolve_short_link(), which could
-- not record the scan. Links of suspended or closed galleries resolve to nothing.
CREATE FUNCTION open_short_link(p_code text, p_source text, p_is_bot boolean)
RETURNS TABLE (tenant_id uuid, gallery_name text, target_type text, target_id uuid)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
    WITH link AS (
        SELECT s.code, s.tenant_id, t.name, s.target_type, s.target_id
        FROM public.short_links s JOIN public.tenants t ON t.id = s.tenant_id
        WHERE s.code = p_code AND t.status NOT IN ('suspended','closed')
    ), scan AS (
        INSERT INTO public.link_events (tenant_id, code, source, is_bot)
        SELECT l.tenant_id, l.code, p_source, p_is_bot FROM link l
    )
    SELECT l.tenant_id, l.name, l.target_type, l.target_id FROM link l
$$;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['short_links','link_events'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant())'
                       ' WITH CHECK (tenant_id = app_tenant())', t);
    END LOOP;
END $$;

-- Codes never change and scans are history, so the application only adds and reads.
GRANT SELECT, INSERT ON short_links TO app;
GRANT SELECT ON link_events TO app;
GRANT SELECT ON short_links, link_events TO app_worker, app_platform;
-- supabase: the Data API roles get EXECUTE on new functions by default; only the API may call these (ADR 0002).
REVOKE ALL ON FUNCTION open_short_link(text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION open_short_link(text, text, boolean) TO app;
REVOKE ALL ON FUNCTION handle_new_auth_user() FROM anon, authenticated; -- missed in R0
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;
