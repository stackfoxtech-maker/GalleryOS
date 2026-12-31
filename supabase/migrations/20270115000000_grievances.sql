-- Grievances, takedown requests and authority requests (bible §34; S-PUB-23, S-ADM-05, ADM-003).

ALTER TABLE moderation_cases DROP CONSTRAINT moderation_cases_source_check,
    ADD CONSTRAINT moderation_cases_source_check CHECK (source IN ('report','screen','grievance'));

CREATE TABLE grievances (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    number text NOT NULL UNIQUE,                      -- cannot be guessed: whoever has it may read the answer
    kind text NOT NULL CHECK (kind IN ('intimate','unlawful','order','copyright','privacy','gallery','other')),
    source text NOT NULL CHECK (source IN ('web','email','letter','authority')),
    name text NOT NULL,
    email text,                                       -- a letter may have none
    phone text,
    url text,
    body text NOT NULL,
    user_id uuid REFERENCES users,
    case_id uuid REFERENCES moderation_cases,         -- the content it is about, for whoever moderates
    status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','acknowledged','resolved','appealed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    due_at timestamptz NOT NULL,
    escalated_at timestamptz,
    acknowledged_by uuid REFERENCES users,
    acknowledged_at timestamptz,
    outcome text CHECK (outcome IN ('acted','no_breach','elsewhere','duplicate','withdrawn')),
    answer text,
    resolved_by uuid REFERENCES users,
    resolved_at timestamptz,
    appeal_text text,
    appealed_at timestamptz,
    review text CHECK (review IN ('upheld','changed')),
    review_note text,
    reviewed_by uuid REFERENCES users,
    reviewed_at timestamptz,
    legal_hold text,                                  -- why it must be kept; null: it is not
    wiped_at timestamptz,
    CHECK (status IN ('received','acknowledged') OR (outcome IS NOT NULL AND answer IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)),
    CHECK (appealed_at IS NULL OR reviewed_by IS NULL OR reviewed_by <> resolved_by)
);
CREATE INDEX grievances_due_ix ON grievances (due_at) WHERE status <> 'resolved';
CREATE INDEX grievances_created_ix ON grievances (created_at DESC);
CREATE INDEX grievances_email_ix ON grievances (lower(email), created_at);
CREATE INDEX grievances_case_ix ON grievances (case_id) WHERE case_id IS NOT NULL;

ALTER TABLE grievances ENABLE ROW LEVEL SECURITY;
ALTER TABLE grievances FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON grievances TO app_platform USING (true) WITH CHECK (true);
GRANT SELECT, UPDATE (status, escalated_at, acknowledged_by, acknowledged_at, outcome, answer, resolved_by, resolved_at, review, review_note, reviewed_by, reviewed_at, legal_hold) ON grievances TO app_platform;

-- Anyone may write to us, without an account. Content on this site that is named goes to the moderators at once, with the same deadline.
CREATE FUNCTION file_grievance(p jsonb, p_minutes int, p_type text, p_key text, p_reason text) RETURNS TABLE (number text, due_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_content jsonb; v_case uuid; v_id uuid := gen_random_uuid();
        v_number text := upper(regexp_replace(encode(extensions.gen_random_bytes(6), 'hex'), '(.{4})(.{4})(.{4})', 'GR-\1-\2-\3'));
BEGIN
    IF p->>'source' = 'web' AND (SELECT count(*) FROM public.grievances g WHERE lower(g.email) = lower(p->>'email') AND g.created_at > now() - interval '1 day') >= 5 THEN
        RAISE EXCEPTION 'too_many_grievances' USING ERRCODE = 'check_violation';
    END IF;
    IF p_type IS NOT NULL THEN
        v_content := public.content_record(p_type, p_key);
        IF (v_content->>'public')::boolean THEN v_case := public.open_case(v_content, p_type, 'grievance', p_reason, 1, p_minutes); END IF;
    END IF;
    INSERT INTO public.grievances (id, number, kind, source, name, email, phone, url, body, user_id, case_id, due_at)
    VALUES (v_id, v_number, p->>'kind', p->>'source', p->>'name', p->>'email', p->>'phone', p->>'url', p->>'body', CASE WHEN p->>'source' = 'web' THEN public.app_user() END, v_case, now() + make_interval(mins => p_minutes));
    INSERT INTO public.outbox (event_id, type, aggregate_id, data)
    SELECT gen_random_uuid(), t, v_id, '{}' FROM unnest(ARRAY['grievance.received', CASE WHEN p_minutes <= 180 AND v_case IS NULL THEN 'grievance.urgent' END]) t WHERE t IS NOT NULL;
    RETURN QUERY SELECT v_number, now() + make_interval(mins => p_minutes);
END $$;

-- What the ticket number opens. Neither who wrote nor what they wrote: the number may have been passed on.
CREATE FUNCTION grievance_status(p_number text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT jsonb_build_object('number', g.number, 'kind', g.kind, 'status', g.status, 'created_at', g.created_at, 'due_at', g.due_at, 'acknowledged_at', g.acknowledged_at,
               'outcome', g.outcome, 'answer', g.answer, 'resolved_at', g.resolved_at, 'appealed_at', g.appealed_at, 'review', g.review, 'review_note', g.review_note, 'reviewed_at', g.reviewed_at,
               'may_appeal', g.status = 'resolved' AND g.appealed_at IS NULL AND g.resolved_at > now() - interval '30 days')
      FROM public.grievances g WHERE g.number = upper(trim(p_number))
$$;

CREATE FUNCTION appeal_grievance(p_number text, p_text text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    UPDATE public.grievances SET status = 'appealed', appeal_text = p_text, appealed_at = now(), due_at = now() + interval '7 days', escalated_at = NULL
     WHERE number = upper(trim(p_number)) AND status = 'resolved' AND appealed_at IS NULL AND resolved_at > now() - interval '30 days';
    RETURN FOUND;
END $$;

-- Every minute, with tend_moderation(): one warning before a deadline, and what is past its time is wiped unless it is on legal hold.
-- shortcut: 3 years, as for approved verification documents; a lawyer should confirm it.
CREATE FUNCTION tend_grievances() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    WITH late AS (
        UPDATE public.grievances SET escalated_at = now() WHERE status <> 'resolved' AND escalated_at IS NULL
           AND due_at < now() + CASE WHEN kind IN ('intimate','unlawful','order') AND status <> 'appealed' THEN interval '45 minutes' ELSE interval '1 day' END RETURNING id)
    INSERT INTO public.outbox (event_id, type, aggregate_id, data) SELECT gen_random_uuid(), 'grievance.urgent', id, '{}' FROM late;
    UPDATE public.grievances SET name = '', email = NULL, phone = NULL, url = NULL, body = '', appeal_text = NULL, wiped_at = now()
     WHERE wiped_at IS NULL AND legal_hold IS NULL AND status = 'resolved' AND coalesce(reviewed_at, resolved_at) < now() - interval '3 years';
$$;

CREATE FUNCTION grievance_mail(p_id uuid) RETURNS TABLE (id uuid, number text, kind text, email text, due_at timestamptz, status text, outcome text, answer text, review text, review_note text, team text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT g.id, g.number, g.kind, g.email, g.due_at, g.status, g.outcome, g.answer, g.review, g.review_note,
           ARRAY(SELECT DISTINCT u.email FROM public.platform_staff s JOIN public.users u ON u.id = s.user_id WHERE s.role IN ('TNS','PSA') AND s.revoked_at IS NULL AND u.email IS NOT NULL)
      FROM public.grievances g WHERE g.id = p_id
$$;

REVOKE ALL ON FUNCTION file_grievance(jsonb, int, text, text, text), grievance_status(text), appeal_grievance(text, text), tend_grievances(), grievance_mail(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION file_grievance(jsonb, int, text, text, text) TO app, app_platform;
GRANT EXECUTE ON FUNCTION grievance_status(text), appeal_grievance(text, text), tend_grievances(), grievance_mail(uuid) TO app;
