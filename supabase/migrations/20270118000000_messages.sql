-- Conversations between a collector and a gallery (bible §12.7; S-ACC-04, S-CRM-03; MSG-001 to MSG-004, MSG-007, MSG-008).
-- One for each person and gallery. It starts with an enquiry, so the person has agreed to share their contact details.
CREATE TABLE threads (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    user_id uuid NOT NULL REFERENCES users,
    contact_id uuid NOT NULL,
    last_at timestamptz NOT NULL DEFAULT now(),
    waiting_since timestamptz,                            -- the oldest message of theirs without an answer
    reminded_at timestamptz,
    person_read_at timestamptz,
    gallery_read_at timestamptz,
    left_at timestamptz,                                  -- the person left; a new enquiry brings them back
    spam_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id)
);
CREATE INDEX threads_user_ix ON threads (user_id, last_at DESC);
CREATE INDEX threads_contact_ix ON threads (tenant_id, contact_id);
CREATE INDEX threads_waiting_ix ON threads (waiting_since) WHERE waiting_since IS NOT NULL;

CREATE TABLE messages (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    thread_id uuid NOT NULL,
    from_gallery boolean NOT NULL,
    author_id uuid NOT NULL REFERENCES users,
    body text NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, thread_id) REFERENCES threads (tenant_id, id)
);
CREATE INDEX messages_thread_ix ON messages (thread_id, created_at);
CREATE INDEX messages_author_ix ON messages (author_id, created_at);

-- Checked for malware before they get here, so whatever is stored may be opened. Encrypted like identity documents.
CREATE TABLE message_files (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL,
    message_id uuid NOT NULL,
    file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 200),
    mime text NOT NULL CHECK (mime IN ('application/pdf','image/jpeg','image/png')),
    size int NOT NULL,
    data_enc bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, message_id) REFERENCES messages (tenant_id, id)
);
CREATE INDEX message_files_message_ix ON message_files (message_id);

CREATE TABLE reply_templates (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    body text NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, name)
);

-- An enquiry about several works is one message and one enquiry for each work.
ALTER TABLE enquiries ADD COLUMN message_id uuid, ADD FOREIGN KEY (tenant_id, message_id) REFERENCES messages (tenant_id, id);
CREATE INDEX enquiries_message_ix ON enquiries (message_id);

-- Enquiries from before there were conversations.
INSERT INTO threads (id, tenant_id, user_id, contact_id, last_at, waiting_since, created_at)
SELECT gen_random_uuid(), e.tenant_id, c.user_id, (array_agg(c.id))[1], max(e.created_at), min(e.created_at) FILTER (WHERE e.first_reply_at IS NULL), min(e.created_at)
  FROM enquiries e JOIN contacts c ON c.id = e.contact_id WHERE c.user_id IS NOT NULL GROUP BY e.tenant_id, c.user_id;
INSERT INTO messages (id, tenant_id, thread_id, from_gallery, author_id, body, created_at)
SELECT e.id, e.tenant_id, t.id, false, t.user_id, e.message, e.created_at FROM enquiries e JOIN threads t ON t.contact_id = e.contact_id;
UPDATE enquiries e SET message_id = m.id FROM messages m WHERE m.id = e.id;

-- 'held' while someone checks it, 'removed' after a decision, null when it was delivered.
CREATE FUNCTION message_limit(p_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT effect FROM public.content_limits WHERE target_type = 'message' AND target_id = p_id
$$;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['threads','messages','message_files','reply_templates'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['threads','reply_templates'] LOOP
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
    END LOOP;
END $$;
-- A gallery never reads a message that waits for a check or was taken down; its author still does.
CREATE POLICY tenant_isolation ON messages USING (tenant_id = app_tenant() AND (message_limit(id) IS NULL OR author_id = app_user())) WITH CHECK (tenant_id = app_tenant());
CREATE POLICY tenant_isolation ON message_files USING (tenant_id = app_tenant() AND EXISTS (SELECT 1 FROM messages m WHERE m.id = message_id)) WITH CHECK (tenant_id = app_tenant());
DROP POLICY tenant_isolation ON enquiries;
CREATE POLICY tenant_isolation ON enquiries USING (tenant_id = app_tenant() AND (message_id IS NULL OR message_limit(message_id) IS NULL)) WITH CHECK (tenant_id = app_tenant());
-- The person's side, outside any gallery.
CREATE POLICY own ON threads FOR SELECT TO app USING (app_tenant() IS NULL AND user_id = app_user());
CREATE POLICY own ON messages FOR SELECT TO app USING (app_tenant() IS NULL AND EXISTS (SELECT 1 FROM threads t WHERE t.id = thread_id) AND (message_limit(id) IS NULL OR author_id = app_user()));
CREATE POLICY own ON message_files FOR SELECT TO app USING (app_tenant() IS NULL AND EXISTS (SELECT 1 FROM messages m WHERE m.id = message_id));

GRANT SELECT, INSERT, UPDATE (contact_id, last_at, waiting_since, person_read_at, gallery_read_at, left_at, spam_at) ON threads TO app;
GRANT SELECT, INSERT ON messages TO app;
GRANT SELECT (id, tenant_id, message_id, file_name, mime, size, data_enc, created_at), INSERT ON message_files TO app;   -- by column: files stay out of the export
GRANT SELECT, INSERT, UPDATE (body), DELETE ON reply_templates TO app;

-- What the person's page shows of the gallery, and whether either side may still write. Read by both sides.
CREATE FUNCTION thread_info(p_id uuid) RETURNS TABLE (gallery text, slug text, listed boolean, verified boolean, open boolean, blocked boolean, reply_hours float8)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT coalesce(g.name, n.name), g.slug, EXISTS (SELECT 1 FROM public.listed_galleries l WHERE l.tenant_id = t.tenant_id), coalesce(g.verification_level, 0) >= 2,
           n.status NOT IN ('suspended','closed') AND t.left_at IS NULL,
           EXISTS (SELECT 1 FROM public.reactions r WHERE r.user_id = t.user_id AND r.target_type = 'gallery' AND r.target_id = g.id AND r.kind = 'hide'),
           (SELECT CASE WHEN count(*) >= 3 THEN percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM e.first_reply_at - e.created_at) / 3600) END
              FROM public.enquiries e WHERE e.tenant_id = t.tenant_id AND e.first_reply_at IS NOT NULL AND e.created_at > now() - interval '90 days')
      FROM public.threads t JOIN public.tenants n ON n.id = t.tenant_id LEFT JOIN public.gallery_profiles g ON g.tenant_id = t.tenant_id
     WHERE t.id = p_id AND (t.tenant_id = public.app_tenant() OR t.user_id = public.app_user())
$$;

-- The automatic check found something in a message the person just wrote. As hold_comment.
CREATE FUNCTION hold_message(p_id uuid, p_severity int, p_minutes int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_content jsonb := public.content_record('message', p_id::text);
BEGIN
    IF (v_content->>'author_id')::uuid IS DISTINCT FROM public.app_user() THEN RAISE EXCEPTION 'not yours' USING ERRCODE = 'insufficient_privilege'; END IF;
    INSERT INTO public.content_limits (target_type, target_id, effect, title, case_id)
    VALUES ('message', p_id, 'held', v_content->>'title', public.open_case(v_content, 'message', 'screen', 'screen', p_severity, p_minutes));
END $$;

-- Let through by a moderator: now it arrives, and the gallery hears of it.
CREATE FUNCTION deliver_message() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v public.messages; v_enquiry uuid;
BEGIN
    SELECT * INTO v FROM public.messages WHERE id = OLD.target_id AND NOT from_gallery;
    IF NOT FOUND THEN RETURN NULL; END IF;
    UPDATE public.threads SET waiting_since = coalesce(waiting_since, now()), last_at = now() WHERE id = v.thread_id AND spam_at IS NULL;
    IF FOUND THEN
        SELECT id INTO v_enquiry FROM public.enquiries WHERE message_id = v.id ORDER BY id LIMIT 1;
        INSERT INTO public.outbox (event_id, tenant_id, type, aggregate_id, data)
        VALUES (gen_random_uuid(), v.tenant_id, CASE WHEN v_enquiry IS NULL THEN 'message.received' ELSE 'enquiry.received' END, coalesce(v_enquiry, v.id), '{}');
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER deliver_message AFTER DELETE ON content_limits FOR EACH ROW WHEN (OLD.target_type = 'message' AND OLD.effect = 'held') EXECUTE FUNCTION deliver_message();

-- Moderation learns about messages. Only the two sides of a conversation can report one.
ALTER TABLE moderation_cases DROP CONSTRAINT moderation_cases_target_type_check,
    ADD CONSTRAINT moderation_cases_target_type_check CHECK (target_type IN ('post','comment','artwork','show','gallery','message'));
ALTER FUNCTION content_record(text, text) RENAME TO public_content_record;
CREATE FUNCTION content_record(p_type text, p_key text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN p_type <> 'message' THEN public.public_content_record(p_type, p_key) ELSE (
        SELECT jsonb_build_object('id', m.id, 'tenant_id', CASE WHEN m.from_gallery THEN m.tenant_id END, 'author_id', CASE WHEN NOT m.from_gallery THEN m.author_id END,
                   'title', CASE WHEN m.from_gallery THEN 'Message from ' || t.name ELSE 'Message to ' || t.name END, 'text', m.body, 'url', NULL, 'images', '[]'::jsonb,
                   'public', NOT public.taken_down('message', m.id))
          FROM public.messages m JOIN public.tenants t ON t.id = m.tenant_id
         WHERE m.id = CASE WHEN p_key ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN p_key::uuid END) END
$$;
CREATE FUNCTION in_conversation(p_message text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (SELECT 1 FROM public.messages m JOIN public.threads t ON t.id = m.thread_id
                    WHERE m.id = CASE WHEN p_message ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN p_message::uuid END
                      AND public.message_limit(m.id) IS NULL AND m.author_id <> public.app_user()
                      AND (t.user_id = public.app_user() OR EXISTS (
                          SELECT 1 FROM public.memberships s JOIN public.member_roles r ON r.membership_id = s.id JOIN public.role_permissions p ON p.role_id = r.role_id
                           WHERE s.tenant_id = m.tenant_id AND s.user_id = public.app_user() AND s.status = 'active' AND (s.expires_at IS NULL OR s.expires_at > now())
                             AND p.permission_key = 'crm.contact.read' AND p.mode = 'allow')))
$$;
ALTER FUNCTION report_content(text, text, text, text, int, int) RENAME TO report_public_content;
CREATE FUNCTION report_content(p_type text, p_key text, p_reason text, p_note text, p_severity int, p_minutes int) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN p_type <> 'message' OR public.in_conversation(p_key) THEN public.report_public_content(p_type, p_key, p_reason, p_note, p_severity, p_minutes) END
$$;

-- What the emails say, in either direction. A person who left, or blocked the gallery, gets none.
CREATE FUNCTION message_mail(p_id uuid) RETURNS TABLE (thread_id uuid, from_gallery boolean, body text, files int, gallery text, person text, person_email text, advisor_id uuid, enquiry_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT t.id, m.from_gallery, m.body, (SELECT count(*)::int FROM public.message_files f WHERE f.message_id = m.id), n.name, c.full_name,
           (SELECT u.email FROM public.users u WHERE u.id = t.user_id AND u.deleted_at IS NULL), c.advisor_id,
           (SELECT e.id FROM public.enquiries e JOIN public.messages q ON q.id = e.message_id WHERE q.thread_id = t.id ORDER BY e.created_at DESC, e.id LIMIT 1)
      FROM public.messages m JOIN public.threads t ON t.id = m.thread_id JOIN public.tenants n ON n.id = t.tenant_id JOIN public.contacts c ON c.id = t.contact_id
     WHERE m.id = p_id AND m.tenant_id = public.app_tenant() AND t.left_at IS NULL AND public.message_limit(m.id) IS NULL AND (m.from_gallery OR t.spam_at IS NULL)
$$;

-- Hourly: tell the managers once when someone waits a day for an answer.
CREATE FUNCTION tend_threads() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    WITH late AS (
        UPDATE public.threads SET reminded_at = now()
         WHERE waiting_since < now() - interval '1 day' AND spam_at IS NULL AND left_at IS NULL AND (reminded_at IS NULL OR reminded_at < waiting_since) RETURNING id, tenant_id)
    INSERT INTO public.outbox (event_id, tenant_id, type, aggregate_id, data) SELECT gen_random_uuid(), tenant_id, 'thread.waiting', id, '{}' FROM late;
$$;

-- As before, but an enquiry about several works counts once.
CREATE OR REPLACE FUNCTION enquiry_target(p_work text, p_gallery text DEFAULT NULL) RETURNS TABLE (tenant_id uuid, artwork_id uuid, sent_today int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT x.tenant_id, x.artwork_id,
           (SELECT count(DISTINCT m.id)::int FROM public.messages m JOIN public.enquiries e ON e.message_id = m.id
             WHERE m.author_id = public.app_user() AND m.created_at > now() - interval '1 day')
      FROM (SELECT a.tenant_id, a.id AS artwork_id FROM public.artworks a JOIN public.tenants t ON t.id = a.tenant_id
              LEFT JOIN public.gallery_profiles p ON p.tenant_id = t.id
             WHERE a.slug = p_work AND a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')
               AND t.status NOT IN ('suspended','closed') AND NOT public.taken_down('artwork', a.id) AND NOT public.taken_down('gallery', p.id)
            UNION ALL
            SELECT g.tenant_id, NULL FROM public.listed_galleries g WHERE p_work IS NULL AND g.slug = p_gallery AND g.state = 'published') x
$$;

REVOKE ALL ON FUNCTION message_limit(uuid), thread_info(uuid), hold_message(uuid, int, int), deliver_message(), content_record(text, text), in_conversation(text), report_content(text, text, text, text, int, int),
    message_mail(uuid), tend_threads() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public_content_record(text, text) FROM app_platform;
REVOKE EXECUTE ON FUNCTION report_public_content(text, text, text, text, int, int) FROM app;
GRANT EXECUTE ON FUNCTION message_limit(uuid), thread_info(uuid), hold_message(uuid, int, int), report_content(text, text, text, text, int, int), message_mail(uuid), tend_threads() TO app;
GRANT EXECUTE ON FUNCTION content_record(text, text) TO app_platform;

-- The works each message asks about, for either side; the person cannot read enquiries, which hold the gallery's stage.
CREATE FUNCTION message_works(p_messages uuid[]) RETURNS TABLE (message_id uuid, artwork_id uuid, title text, slug text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT e.message_id, a.id, a.title, a.slug FROM public.enquiries e JOIN public.artworks a ON a.id = e.artwork_id JOIN public.messages m ON m.id = e.message_id JOIN public.threads t ON t.id = m.thread_id
     WHERE e.message_id = ANY (p_messages) AND (t.tenant_id = public.app_tenant() OR t.user_id = public.app_user()) ORDER BY e.id
$$;
REVOKE ALL ON FUNCTION message_works(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION message_works(uuid[]) TO app;
