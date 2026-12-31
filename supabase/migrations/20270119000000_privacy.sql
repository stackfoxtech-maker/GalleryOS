-- Privacy centre (S-ACC-08; bible §34, CRM-021, MSG-009, MSG-010): who holds a person's details, taking them back, a copy of
-- everything, deleting the account, and which emails come when.
ALTER TABLE contacts ADD COLUMN erasure_requested_at timestamptz, ADD COLUMN erased_at timestamptz;
CREATE INDEX contacts_erasure_ix ON contacts (erasure_requested_at) WHERE erasure_requested_at IS NOT NULL AND erased_at IS NULL;

-- The log says that something was changed, by whom and when; only what it was can go. The app itself cannot update it at all.
CREATE FUNCTION guard_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.diff = '{"erased": true}' AND to_jsonb(NEW) - 'diff' = to_jsonb(OLD) - 'diff' THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'audit_log row is locked' USING ERRCODE = 'check_violation';
END $$;
DROP TRIGGER audit_append ON audit_log;
CREATE TRIGGER audit_append BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION guard_audit();
CREATE INDEX audit_log_entity_ix ON audit_log (entity_id);

CREATE TABLE account_deletions (
    user_id uuid PRIMARY KEY REFERENCES users,
    requested_at timestamptz NOT NULL DEFAULT now(),
    due_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
    done_at timestamptz
);
-- No row means the defaults: every email, and reminders not at night (§12.9).
CREATE TABLE mail_settings (
    user_id uuid PRIMARY KEY REFERENCES users,
    muted text[] NOT NULL DEFAULT '{}' CHECK (muted <@ ARRAY['messages','enquiries','reminders']),
    quiet_from time DEFAULT '21:00',
    quiet_until time DEFAULT '09:00',
    timezone text NOT NULL DEFAULT 'Asia/Kolkata',
    quiet_all boolean NOT NULL DEFAULT false,             -- also messages and enquiries, not only reminders
    CHECK ((quiet_from IS NULL) = (quiet_until IS NULL)), CHECK (quiet_from <> quiet_until)
);
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['account_deletions','mail_settings'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY own ON %I TO app USING (user_id = app_user()) WITH CHECK (user_id = app_user())', t);
    END LOOP;
END $$;
GRANT SELECT, INSERT (user_id), DELETE ON account_deletions TO app;
GRANT SELECT, INSERT, UPDATE ON mail_settings TO app;

-- The records a gallery has of the same person: the contact and those merged into it, but from an account never another account's.
CREATE FUNCTION contact_records(p_contact uuid) RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH me AS (SELECT id, user_id, merged_into FROM public.contacts WHERE id = p_contact),
         root AS (SELECT coalesce((SELECT r.id FROM public.contacts r, me WHERE r.id = me.merged_into AND (r.user_id IS NULL OR r.user_id = me.user_id)), (SELECT id FROM me)) AS id)
    SELECT array_agg(c.id) FROM public.contacts c, root, me WHERE c.id = root.id OR c.id = me.id OR (c.merged_into = root.id AND (c.user_id IS NULL OR me.user_id IS NULL OR c.user_id = me.user_id))
$$;

-- What a gallery has to keep about someone, and until when; no rows when nothing.
-- shortcut: 8 years for every document (§34.2 "confirm, commonly 8 years"); change it here when a lawyer has said how long.
CREATE FUNCTION contact_kept(p_ids uuid[]) RETURNS TABLE (what text, until timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT * FROM (
        SELECT 'invoices and quotes', max(issued_at) + interval '8 years' FROM public.invoices WHERE contact_id = ANY (p_ids) AND status <> 'draft'
        UNION ALL
        SELECT 'agreements', max(greatest(sent_at, signed_at, ended_at, CASE WHEN status = 'signed' THEN coalesce(ends_on::timestamptz, now()) END)) + interval '8 years'
          FROM public.consignments WHERE contact_id = ANY (p_ids) AND document IS NOT NULL
        UNION ALL
        SELECT 'payouts', max(prepared_at) + interval '8 years' FROM public.payouts WHERE contact_id = ANY (p_ids)
        UNION ALL
        SELECT 'a work on hold', max(upper(period)) FROM public.holds WHERE contact_id = ANY (p_ids) AND released_at IS NULL
    ) k (what, until) WHERE until > now()
$$;

-- What the person last said about a purpose, to one gallery.
CREATE FUNCTION consent_on(p_tenant uuid, p_user uuid, p_purpose text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT coalesce((SELECT action = 'granted' FROM public.consents WHERE tenant_id = p_tenant AND subject_user_id = p_user AND purpose = p_purpose ORDER BY at DESC, id DESC LIMIT 1), false)
$$;

-- Every gallery that has the person's details because they shared them.
CREATE FUNCTION my_galleries() RETURNS TABLE (id uuid, gallery text, slug text, name text, email text, phone text, since timestamptz, thread_id uuid,
    email_marketing boolean, whatsapp_marketing boolean, withdrawn_at timestamptz, kept text[], kept_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT c.id, coalesce(g.name, n.name), l.slug, r.full_name, r.email, r.phone,
           coalesce((SELECT min(s.at) FROM public.consents s WHERE s.tenant_id = c.tenant_id AND s.subject_user_id = c.user_id), c.created_at),
           (SELECT t.id FROM public.threads t WHERE t.tenant_id = c.tenant_id AND t.user_id = c.user_id AND t.left_at IS NULL),
           public.consent_on(c.tenant_id, c.user_id, 'email_marketing'), public.consent_on(c.tenant_id, c.user_id, 'whatsapp_marketing'),
           c.erasure_requested_at, k.what, k.until
      FROM public.contacts c JOIN public.tenants n ON n.id = c.tenant_id LEFT JOIN public.gallery_profiles g ON g.tenant_id = c.tenant_id
      LEFT JOIN public.listed_galleries l ON l.tenant_id = c.tenant_id
      CROSS JOIN LATERAL (SELECT public.contact_records(c.id) AS ids) x
      JOIN public.contacts r ON r.id = CASE WHEN c.merged_into = ANY (x.ids) THEN c.merged_into ELSE c.id END
      CROSS JOIN LATERAL (SELECT array_agg(f.what) AS what, max(f.until) AS until FROM public.contact_kept(x.ids) f) k
     WHERE c.user_id = public.app_user() AND c.erased_at IS NULL ORDER BY 2, c.id
$$;

-- "Yes" or "no" to news from one gallery. False when it is not one of theirs. A withdrawal is told to the gallery, which may send from elsewhere.
CREATE FUNCTION set_marketing(p_contact uuid, p_purpose text, p_on boolean, p_version text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_tenant uuid; v_id uuid := gen_random_uuid();
BEGIN
    IF p_purpose NOT IN ('email_marketing','whatsapp_marketing') THEN RAISE EXCEPTION 'purpose' USING ERRCODE = 'check_violation'; END IF;
    SELECT tenant_id INTO v_tenant FROM public.contacts WHERE id = p_contact AND user_id = public.app_user() AND erasure_requested_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    IF public.consent_on(v_tenant, public.app_user(), p_purpose) = p_on THEN RETURN true; END IF;
    INSERT INTO public.consents (id, tenant_id, subject_user_id, contact_id, purpose, action, notice_version, source)
    VALUES (v_id, v_tenant, public.app_user(), p_contact, p_purpose, CASE WHEN p_on THEN 'granted' ELSE 'withdrawn' END, p_version, 'privacy_page');
    IF NOT p_on THEN INSERT INTO public.outbox (event_id, tenant_id, type, aggregate_id, data) VALUES (gen_random_uuid(), v_tenant, 'consent.withdrawn', v_id, '{}'); END IF;
    RETURN true;
END $$;

-- Taking the details back from one gallery: it can use them no more from now on, hears of it, and a day later they are gone (tend_privacy).
CREATE FUNCTION start_erasure(p_contact uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.contacts; v_purpose text; v_id uuid;
BEGIN
    SELECT * INTO c FROM public.contacts WHERE id = p_contact FOR UPDATE;
    IF c.erasure_requested_at IS NOT NULL THEN RETURN; END IF;
    FOREACH v_purpose IN ARRAY ARRAY['email_marketing','whatsapp_marketing','enquiry_contact_share'] LOOP
        IF v_purpose = 'enquiry_contact_share' OR public.consent_on(c.tenant_id, c.user_id, v_purpose) THEN
            v_id := gen_random_uuid();
            INSERT INTO public.consents (id, tenant_id, subject_user_id, contact_id, purpose, action, notice_version, source)
            VALUES (v_id, c.tenant_id, c.user_id, c.id, v_purpose, 'withdrawn', 'enq-1.0', 'privacy_page');
        END IF;
    END LOOP;
    UPDATE public.contacts SET erasure_requested_at = now() WHERE id = ANY (public.contact_records(p_contact));
    UPDATE public.threads SET left_at = coalesce(left_at, now()), waiting_since = NULL WHERE tenant_id = c.tenant_id AND user_id = c.user_id;
    INSERT INTO public.outbox (event_id, tenant_id, type, aggregate_id, data) VALUES (gen_random_uuid(), c.tenant_id, 'consent.withdrawn', v_id, '{}');
END $$;
CREATE FUNCTION take_back(p_contact uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM 1 FROM public.contacts WHERE id = p_contact AND user_id = public.app_user() AND erased_at IS NULL;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM public.start_erasure(p_contact);
    RETURN true;
END $$;

-- They shared their details with this gallery again, so there is nothing to erase.
CREATE FUNCTION share_again() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.contacts SET erasure_requested_at = NULL
     WHERE id IN (SELECT unnest(public.contact_records(c.id)) FROM public.contacts c WHERE c.tenant_id = public.app_tenant() AND c.user_id = public.app_user() AND c.erasure_requested_at IS NOT NULL)
$$;

-- What the gallery sees on the contact. The emails to both sides use it too.
CREATE FUNCTION erasure_state(p_contact uuid) RETURNS TABLE (what text[], until timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT array_agg(k.what), max(k.until) FROM public.contact_kept(public.contact_records(p_contact)) k
     WHERE EXISTS (SELECT 1 FROM public.contacts WHERE id = p_contact AND tenant_id = public.app_tenant())
$$;

CREATE FUNCTION wipe_contact(p_ids uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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

-- The account itself. A name stays where the person worked for a gallery, because its records say who did what.
CREATE FUNCTION erase_account(p_user uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.start_erasure(id) FROM public.contacts WHERE user_id = p_user AND erased_at IS NULL;
    DELETE FROM public.saves WHERE user_id = p_user;
    DELETE FROM public.boards WHERE user_id = p_user;
    DELETE FROM public.reactions WHERE user_id = p_user;
    DELETE FROM public.follows WHERE follower_id = p_user;
    DELETE FROM public.post_seen WHERE user_id = p_user;
    DELETE FROM public.feed_orders WHERE user_id = p_user;
    DELETE FROM public.mail_settings WHERE user_id = p_user;
    UPDATE public.comments SET body = NULL, deleted_at = coalesce(deleted_at, now()), author_name = 'Deleted' WHERE author_id = p_user;
    UPDATE public.listing_claims SET claimant_email = NULL WHERE claimant_id = p_user;
    UPDATE public.users SET email = NULL, phone = NULL, handle = NULL, deleted_at = now(),
           display_name = CASE WHEN EXISTS (SELECT 1 FROM public.memberships WHERE user_id = p_user) OR EXISTS (SELECT 1 FROM public.platform_staff WHERE user_id = p_user) THEN display_name ELSE 'Deleted person' END
     WHERE id = p_user;
    -- supabase: the sign-in itself. The row stays, because public.users points to it; the same address can make a new account.
    DELETE FROM auth.sessions WHERE user_id = p_user;
    DELETE FROM auth.identities WHERE user_id = p_user;
    DELETE FROM auth.one_time_tokens WHERE user_id = p_user;
    UPDATE auth.users SET email = NULL, phone = NULL, raw_user_meta_data = '{}', encrypted_password = NULL, deleted_at = now() WHERE id = p_user;
    UPDATE public.account_deletions SET done_at = now() WHERE user_id = p_user;
END $$;

-- Someone who still works for a gallery, or for the platform, would leave it without them.
CREATE FUNCTION still_works(p_user uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT coalesce(array_agg(name ORDER BY name), '{}') FROM (
        SELECT t.name FROM public.memberships m JOIN public.tenants t ON t.id = m.tenant_id WHERE m.user_id = p_user AND m.status IN ('active','suspended') AND t.status <> 'closed'
        UNION ALL SELECT 'Gallery OS' WHERE EXISTS (SELECT 1 FROM public.platform_staff WHERE user_id = p_user AND revoked_at IS NULL)) w
$$;

-- Hourly.
CREATE FUNCTION tend_privacy() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record;
BEGIN
    FOR r IN SELECT user_id FROM public.account_deletions WHERE done_at IS NULL AND due_at <= now() AND public.still_works(user_id) = '{}' FOR UPDATE SKIP LOCKED LOOP
        PERFORM public.erase_account(r.user_id);
    END LOOP;
    -- The record that belongs to the account stands for those merged with it.
    FOR r IN SELECT id FROM public.contacts WHERE erasure_requested_at < now() - interval '1 day' AND erased_at IS NULL AND user_id IS NOT NULL FOR UPDATE SKIP LOCKED LOOP
        PERFORM public.wipe_contact(public.contact_records(r.id));
    END LOOP;
    -- Uploaded lists of people are needed only while they are being imported.
    UPDATE public.imports SET rows = '[]' WHERE kind = 'contacts' AND status <> 'new' AND created_at < now() - interval '30 days' AND rows <> '[]';
    DELETE FROM public.imports WHERE kind = 'contacts' AND status = 'new' AND created_at < now() - interval '30 days';
END $$;

-- A copy of everything about the person, for them.
CREATE FUNCTION my_data() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    WITH me AS (SELECT public.app_user() AS id), held AS (SELECT c.id, coalesce(g.name, n.name) AS gallery, public.contact_records(c.id) AS ids
        FROM public.contacts c JOIN me ON c.user_id = me.id JOIN public.tenants n ON n.id = c.tenant_id LEFT JOIN public.gallery_profiles g ON g.tenant_id = c.tenant_id)
    SELECT jsonb_build_object(
        'account', (SELECT jsonb_agg(jsonb_build_object('email', u.email, 'phone', u.phone, 'name', u.display_name, 'since', u.created_at)) FROM public.users u, me WHERE u.id = me.id),
        'sign_ins', (SELECT jsonb_agg(jsonb_build_object('device', public.device_name(s.user_agent), 'signed_in', s.created_at, 'last_seen', s.refreshed_at) ORDER BY s.created_at) FROM auth.sessions s, me WHERE s.user_id = me.id),
        'galleries_with_my_details', (SELECT jsonb_agg(to_jsonb(g) - 'id' - 'thread_id' - 'slug') FROM public.my_galleries() g),
        'consents', (SELECT jsonb_agg(jsonb_build_object('gallery', n.name, 'purpose', c.purpose, 'action', c.action, 'wording', c.notice_version, 'where', c.source, 'at', c.at) ORDER BY c.at)
                       FROM public.consents c JOIN me ON c.subject_user_id = me.id LEFT JOIN public.tenants n ON n.id = c.tenant_id),
        'enquiries', (SELECT jsonb_agg(jsonb_build_object('gallery', h.gallery, 'work', a.title, 'message', e.message, 'name', e.sender_name, 'email', e.sender_email, 'phone', e.sender_phone, 'at', e.created_at) ORDER BY e.created_at)
                        FROM held h JOIN public.enquiries e ON e.contact_id = ANY (h.ids) AND (e.sender_email IS NULL OR e.sender_email = (SELECT lower(u.email) FROM public.users u, me WHERE u.id = me.id)) LEFT JOIN public.artworks a ON a.id = e.artwork_id),
        'messages', (SELECT jsonb_agg(jsonb_build_object('gallery', n.name, 'from', CASE WHEN m.from_gallery THEN n.name ELSE 'me' END, 'message', m.body, 'at', m.created_at,
                        'files', (SELECT string_agg(f.file_name, ', ') FROM public.message_files f WHERE f.message_id = m.id)) ORDER BY m.created_at)
                       FROM public.threads t JOIN me ON t.user_id = me.id JOIN public.tenants n ON n.id = t.tenant_id JOIN public.messages m ON m.thread_id = t.id
                      WHERE public.message_limit(m.id) IS NULL OR NOT m.from_gallery),
        'invoices_to_me', (SELECT jsonb_agg(jsonb_build_object('gallery', h.gallery, 'kind', i.kind, 'number', i.number, 'issued', i.issued_at, 'total', i.total_minor / 100.0, 'currency', i.currency) ORDER BY i.issued_at)
                             FROM held h JOIN public.invoices i ON i.contact_id = ANY (h.ids) AND i.status <> 'draft'),
        'saved_works', (SELECT jsonb_agg(jsonb_build_object('work', a.title, 'artist', r.name, 'board', b.name, 'note', s.note, 'at', s.created_at) ORDER BY s.created_at)
                          FROM public.saves s JOIN me ON s.user_id = me.id JOIN public.artworks a ON a.id = s.artwork_id JOIN public.artists r ON r.id = a.artist_id LEFT JOIN public.boards b ON b.id = s.board_id),
        'boards', (SELECT jsonb_agg(jsonb_build_object('name', b.name, 'link_open_until', b.share_until, 'at', b.created_at) ORDER BY b.created_at) FROM public.boards b, me WHERE b.user_id = me.id),
        'following', (SELECT jsonb_agg(jsonb_build_object('kind', f.target_type, 'name', coalesce((SELECT g.name FROM public.gallery_profiles g WHERE g.id = f.target_id), (SELECT min(a.name) FROM public.listed_artists a WHERE a.identity_id = f.target_id),
                        (SELECT x.title FROM public.exhibitions x WHERE x.id = f.target_id)), 'muted', f.muted, 'at', f.created_at) ORDER BY f.created_at) FROM public.follows f, me WHERE f.follower_id = me.id),
        'likes_saves_and_blocks', (SELECT jsonb_agg(jsonb_build_object('what', r.kind, 'kind', r.target_type, 'id', r.target_id, 'at', r.created_at) ORDER BY r.created_at) FROM public.reactions r, me WHERE r.user_id = me.id),
        'comments', (SELECT jsonb_agg(jsonb_build_object('post', c.post_id, 'name', c.author_name, 'comment', c.body, 'at', c.created_at) ORDER BY c.created_at) FROM public.comments c, me WHERE c.author_id = me.id AND c.body IS NOT NULL),
        'posts_seen', (SELECT jsonb_agg(jsonb_build_object('post', p.post_id, 'at', p.seen_at) ORDER BY p.seen_at) FROM public.post_seen p, me WHERE p.user_id = me.id),
        'reports_i_made', (SELECT jsonb_agg(jsonb_build_object('about', k.snapshot->>'title', 'reason', r.reason, 'note', r.note, 'at', r.created_at) ORDER BY r.created_at) FROM public.moderation_reports r JOIN me ON r.reporter_id = me.id JOIN public.moderation_cases k ON k.id = r.case_id),
        'complaints', (SELECT jsonb_agg(jsonb_build_object('number', g.number, 'kind', g.kind, 'text', g.body, 'answer', g.answer, 'at', g.created_at) ORDER BY g.created_at) FROM public.grievances g, me WHERE g.user_id = me.id),
        'work_at_galleries', (SELECT jsonb_agg(jsonb_build_object('gallery', t.name, 'status', m.status)) FROM public.memberships m JOIN me ON m.user_id = me.id JOIN public.tenants t ON t.id = m.tenant_id),
        'email_settings', (SELECT jsonb_agg(to_jsonb(s) - 'user_id') FROM public.mail_settings s, me WHERE s.user_id = me.id))
$$;

CREATE FUNCTION deletion_mail(p_user uuid) RETURNS TABLE (email text, due_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT u.email, d.due_at FROM public.account_deletions d JOIN public.users u ON u.id = d.user_id WHERE d.user_id = p_user AND d.done_at IS NULL AND u.email IS NOT NULL
$$;

CREATE FUNCTION rename_me(p_name text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.users SET display_name = p_name WHERE id = public.app_user()
$$;

-- Which of these people want this kind of email, and when the next one may go out (null: now).
CREATE FUNCTION mail_choices(p_emails text[], p_kind text) RETURNS TABLE (user_id uuid, email text, muted boolean, wake timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT u.id, u.email, p_kind = ANY (s.muted),
           CASE WHEN s.quiet_from IS NOT NULL AND (p_kind = 'reminders' OR s.quiet_all)
                 AND CASE WHEN s.quiet_from < s.quiet_until THEN l.t >= s.quiet_from AND l.t < s.quiet_until ELSE l.t >= s.quiet_from OR l.t < s.quiet_until END
                THEN (l.d + s.quiet_until + CASE WHEN l.t >= s.quiet_until THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE s.timezone END
      FROM public.users u LEFT JOIN public.mail_settings m ON m.user_id = u.id
      CROSS JOIN LATERAL (SELECT coalesce(m.muted, '{}') AS muted, CASE WHEN m.user_id IS NULL THEN '21:00' ELSE m.quiet_from END AS quiet_from, CASE WHEN m.user_id IS NULL THEN '09:00' ELSE m.quiet_until END AS quiet_until,
                                 coalesce(m.timezone, 'Asia/Kolkata') AS timezone, coalesce(m.quiet_all, false) AS quiet_all) s
      CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE s.timezone)::time AS t, (now() AT TIME ZONE s.timezone)::date AS d) l
     WHERE u.email = ANY (p_emails) AND u.deleted_at IS NULL
$$;
-- From the link in an email, which proves who it is without signing in.
CREATE FUNCTION mute_mail(p_user uuid, p_kind text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    INSERT INTO public.mail_settings (user_id, muted) SELECT id, ARRAY[p_kind] FROM public.users WHERE id = p_user AND deleted_at IS NULL
    ON CONFLICT (user_id) DO UPDATE SET muted = array_append(array_remove(mail_settings.muted, p_kind), p_kind)
$$;

-- As before, and with the event's data: whom one copy is for.
DROP FUNCTION claim_outbox(text[]);
CREATE FUNCTION claim_outbox(p_types text[]) RETURNS TABLE (event_id uuid, tenant_id uuid, type text, aggregate_id uuid, attempts int, data jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.outbox o
       SET attempts = o.attempts + 1, next_attempt_at = now() + interval '1 minute' * power(2, o.attempts)
     WHERE o.event_id = (SELECT p.event_id FROM public.outbox p
                          WHERE p.published_at IS NULL AND p.type = ANY (p_types) AND p.next_attempt_at <= now()
                            AND p.attempts < 10
                          ORDER BY p.occurred_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING o.event_id, o.tenant_id, o.type, o.aggregate_id, o.attempts, o.data
$$;

REVOKE ALL ON FUNCTION guard_audit(), contact_records(uuid), contact_kept(uuid[]), consent_on(uuid, uuid, text), my_galleries(), set_marketing(uuid, text, boolean, text), start_erasure(uuid), take_back(uuid),
    share_again(), erasure_state(uuid), wipe_contact(uuid[]), erase_account(uuid), still_works(uuid), tend_privacy(), my_data(), deletion_mail(uuid), rename_me(text), mail_choices(text[], text), mute_mail(uuid, text), claim_outbox(text[])
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION consent_on(uuid, uuid, text), my_galleries(), set_marketing(uuid, text, boolean, text), take_back(uuid), share_again(), erasure_state(uuid), still_works(uuid), tend_privacy(),
    my_data(), deletion_mail(uuid), rename_me(text), mail_choices(text[], text), mute_mail(uuid, text), claim_outbox(text[]) TO app;
