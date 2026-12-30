-- Delivery of outbox events by email (bible §25.5, §12.9).
-- shortcut: the bible fans the outbox out through Redis and BullMQ; one consumer (email) polls it here, so
-- published_at means "emailed". Add a queue, or a row per consumer, when a second consumer needs an event.

ALTER TABLE outbox
    ADD COLUMN attempts int NOT NULL DEFAULT 0,
    ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN last_error text;

-- The sender works across galleries, so it claims and closes events through these owner-run functions and
-- then reads each event's gallery under row-level security as usual.
-- Claiming leases the event: if the sender dies or fails, the event comes back after 1, 2, 4 ... minutes, and
-- stops after 10 tries (about 17 hours). The first lease must outlast one send. Two senders never get the same event.
CREATE FUNCTION claim_outbox(p_types text[])
RETURNS TABLE (event_id uuid, tenant_id uuid, type text, aggregate_id uuid, attempts int)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.outbox o
       SET attempts = o.attempts + 1, next_attempt_at = now() + interval '1 minute' * power(2, o.attempts)
     WHERE o.event_id = (SELECT p.event_id FROM public.outbox p
                          WHERE p.published_at IS NULL AND p.type = ANY (p_types) AND p.next_attempt_at <= now()
                            AND p.attempts < 10
                          ORDER BY p.occurred_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING o.event_id, o.tenant_id, o.type, o.aggregate_id, o.attempts
$$;

CREATE FUNCTION finish_outbox(p_event_id uuid, p_error text DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.outbox
       SET published_at = CASE WHEN p_error IS NULL THEN now() END, last_error = left(p_error, 500)
     WHERE event_id = p_event_id AND published_at IS NULL
$$;

REVOKE ALL ON FUNCTION claim_outbox(text[]), finish_outbox(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_outbox(text[]), finish_outbox(uuid, text) TO app;
