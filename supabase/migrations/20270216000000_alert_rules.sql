-- S-SET-06 "alert rules": owners choose what they hear about by email. A change of where money goes is on from the start.
ALTER TABLE data_rules ADD COLUMN alerts text[] NOT NULL DEFAULT '{bank}' CHECK (alerts <@ ARRAY['bank','access','exports','prices']);

-- The kinds match TOPICS in security.service.ts, where the email's link leads. The alerts themselves are always one of them.
CREATE FUNCTION alert_kind(p_action text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT CASE WHEN p_action = 'tenant.alerts' THEN 'alerts'
                WHEN p_action = 'payout.bank_details' OR p_action LIKE 'integration.%' THEN 'bank'
                WHEN p_action LIKE 'member.%' OR p_action LIKE 'invitation.%' OR p_action LIKE 'support.%' THEN 'access'
                WHEN p_action LIKE 'export.%' THEN 'exports'
                WHEN p_action IN ('artwork.price','edition.price') THEN 'prices' END $$;

-- On the log itself, so whatever is logged can be heard of. Five minutes go into one email; one that is about to
-- leave takes nothing more, so nothing falls between two.
CREATE FUNCTION raise_alert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_kind text := public.alert_kind(NEW.action);
BEGIN
    IF v_kind = 'alerts' OR v_kind = ANY (coalesce((SELECT alerts FROM public.data_rules WHERE tenant_id = NEW.tenant_id), '{bank}')) THEN
        INSERT INTO public.outbox (event_id, tenant_id, type, aggregate_id, data, next_attempt_at)
        SELECT gen_random_uuid(), NEW.tenant_id, 'security.alert', NEW.id, jsonb_build_object('kind', v_kind), now() + interval '5 minutes'
         WHERE NOT EXISTS (SELECT 1 FROM public.outbox WHERE published_at IS NULL AND tenant_id = NEW.tenant_id AND type = 'security.alert' AND data->>'kind' = v_kind AND next_attempt_at > now() + interval '30 seconds');
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER audit_alert AFTER INSERT ON audit_log FOR EACH ROW WHEN (NEW.tenant_id IS NOT NULL AND alert_kind(NEW.action) IS NOT NULL) EXECUTE FUNCTION raise_alert();
REVOKE ALL ON FUNCTION alert_kind(text), raise_alert() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION alert_kind(text) TO app, app_worker, app_platform, service_role;
