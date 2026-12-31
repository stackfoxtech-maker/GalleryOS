-- S-SET-07 "scheduled copies, retention settings". Both are off until an owner switches them on.
CREATE TABLE data_rules (
    tenant_id uuid PRIMARY KEY REFERENCES tenants,
    copies text CHECK (copies IN ('week','month')),
    copies_for uuid REFERENCES users,                       -- who hears that a copy is ready
    next_copy_on date,
    contacts_years int CHECK (contacts_years IN (1,2,3,5,8)), -- delete contacts with whom nothing happened for so long
    contacts_from date,                                     -- not before this day, so a wrong choice can be undone
    CHECK ((copies IS NULL) = (next_copy_on IS NULL) AND (copies IS NULL OR copies_for IS NOT NULL)),
    CHECK ((contacts_years IS NULL) = (contacts_from IS NULL))
);
ALTER TABLE data_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON data_rules USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
GRANT SELECT, INSERT, UPDATE ON data_rules TO app;

-- Made by the schedule: nobody has just signed in for it, so the download asks for that.
ALTER TABLE exports ADD COLUMN scheduled boolean NOT NULL DEFAULT false;

-- Contacts with whom nothing has happened for a year or longer, and since when. Left out: anyone the law or something
-- unfinished makes the gallery keep, and anyone who agreed to news. A merged record counts with the one it went into.
CREATE FUNCTION quiet_contacts(p_tenant uuid) RETURNS TABLE (contact_id uuid, last_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH old AS (
        SELECT c.id, public.contact_records(c.id) AS ids FROM public.contacts c
         WHERE c.tenant_id = p_tenant AND c.merged_into IS NULL AND c.erased_at IS NULL AND c.erasure_requested_at IS NULL AND c.created_at < now() - interval '1 year'
    ), seen AS (
        SELECT o.id, o.ids, (SELECT max(t) FROM (
            SELECT max(greatest(created_at, edited_at, follow_up_on)) FROM public.contacts WHERE id = ANY (o.ids)
            UNION ALL SELECT max(created_at) FROM public.enquiries WHERE contact_id = ANY (o.ids)
            UNION ALL SELECT max(created_at) FROM public.activities WHERE contact_id = ANY (o.ids)
            UNION ALL SELECT max(greatest(created_at, last_at, person_read_at)) FROM public.threads WHERE contact_id = ANY (o.ids)
            UNION ALL SELECT max(greatest(created_at, closed_at)) FROM public.offers WHERE contact_id = ANY (o.ids)
            UNION ALL SELECT max(greatest(created_at, released_at)) FROM public.holds WHERE contact_id = ANY (o.ids)
            UNION ALL SELECT max(greatest(created_at, issued_at)) FROM public.invoices WHERE contact_id = ANY (o.ids)
            UNION ALL SELECT max(greatest(created_at, ended_at)) FROM public.consignments WHERE contact_id = ANY (o.ids)
            UNION ALL SELECT max(created_at) FROM public.publications WHERE contact_id = ANY (o.ids)
            UNION ALL SELECT max(created_at) FROM public.record_files WHERE contact_id = ANY (o.ids)
            UNION ALL SELECT max(at) FROM public.consents WHERE contact_id = ANY (o.ids)
        ) x (t)) AS last_at FROM old o
    )
    SELECT s.id, s.last_at FROM seen s
     WHERE s.last_at < now() - interval '1 year'
       AND NOT EXISTS (SELECT 1 FROM public.contact_kept(s.ids))
       AND NOT EXISTS (SELECT 1 FROM public.waitlist WHERE contact_id = ANY (s.ids))
       AND NOT EXISTS (SELECT 1 FROM public.offers WHERE contact_id = ANY (s.ids) AND status = 'open')
       AND NOT EXISTS (SELECT 1 FROM public.artists WHERE contact_id = ANY (s.ids))
       AND NOT EXISTS (SELECT 1 FROM public.consignments WHERE contact_id = ANY (s.ids) AND ended_at IS NULL AND status IN ('sent','signed'))
       AND NOT EXISTS (SELECT 1 FROM (SELECT DISTINCT ON (contact_id, purpose) action FROM public.consents
                                       WHERE contact_id = ANY (s.ids) AND purpose IN ('email_marketing','whatsapp_marketing') ORDER BY contact_id, purpose, at DESC, id DESC) n WHERE n.action = 'granted')
$$;

-- For the settings page: how many each choice would delete today.
CREATE FUNCTION my_quiet_contacts() RETURNS TABLE (contact_id uuid, last_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT * FROM public.quiet_contacts(public.app_tenant()) $$;

-- Hourly.
CREATE FUNCTION tend_data() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; v_who uuid; v_id uuid; v_ids uuid[]; v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
BEGIN
    FOR r IN SELECT d.* FROM public.data_rules d JOIN public.tenants t ON t.id = d.tenant_id
              WHERE d.next_copy_on <= v_today AND t.status <> 'closed' FOR UPDATE OF d SKIP LOCKED LOOP
        -- If they no longer may, the next owner hears of it; if there is none, nobody does.
        SELECT m.user_id INTO v_who FROM public.memberships m JOIN public.member_roles mr ON mr.membership_id = m.id JOIN public.role_permissions p ON p.role_id = mr.role_id
         WHERE m.tenant_id = r.tenant_id AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now()) AND p.permission_key = 'data.export.full' AND p.mode = 'allow'
         ORDER BY m.user_id <> r.copies_for, m.id LIMIT 1;
        IF v_who IS NOT NULL THEN
            v_id := gen_random_uuid();
            INSERT INTO public.exports (id, tenant_id, kind, requested_by, expires_at, scheduled) VALUES (v_id, r.tenant_id, 'full', v_who, now() + interval '7 days', true);
            INSERT INTO public.outbox (event_id, tenant_id, type, aggregate_id, data) VALUES (gen_random_uuid(), r.tenant_id, 'export.ready', v_id, '{}');
            INSERT INTO public.audit_log (id, tenant_id, action, entity, entity_id, diff) VALUES (gen_random_uuid(), r.tenant_id, 'export.create', 'export', v_id, jsonb_build_object('kind', 'full', 'for', v_who, 'scheduled', true));
        END IF;
        UPDATE public.data_rules SET next_copy_on = (v_today + CASE copies WHEN 'week' THEN interval '7 days' ELSE interval '1 month' END)::date WHERE tenant_id = r.tenant_id;
    END LOOP;
    FOR r IN SELECT d.tenant_id, q.contact_id FROM public.data_rules d JOIN public.tenants t ON t.id = d.tenant_id CROSS JOIN LATERAL public.quiet_contacts(d.tenant_id) q
              WHERE d.contacts_from <= v_today AND t.status NOT IN ('suspended','closed') AND q.last_at < now() - make_interval(years => d.contacts_years) LIMIT 500 LOOP
        v_ids := public.contact_records(r.contact_id);
        PERFORM public.wipe_contact(v_ids);
        UPDATE public.enquiries SET message = 'Deleted, because nothing had happened for a long time.' WHERE contact_id = ANY (v_ids);
        INSERT INTO public.audit_log (id, tenant_id, action, entity, entity_id) VALUES (gen_random_uuid(), r.tenant_id, 'contact.expire', 'contact', r.contact_id);
    END LOOP;
END $$;
REVOKE ALL ON FUNCTION quiet_contacts(uuid), my_quiet_contacts(), tend_data() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION my_quiet_contacts(), tend_data() TO app;
