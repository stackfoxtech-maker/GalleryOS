-- Approvals inbox (S-DSH-05; bible §6.7). The table and its self-approval check came with tenancy.
-- Beyond the bible: what is asked in words, why, the answer's reason, and when an unanswered request closes.
ALTER TABLE approvals
    ADD COLUMN summary text NOT NULL,
    ADD COLUMN reason text,
    ADD COLUMN decision_note text,
    ADD COLUMN expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days';
-- One open question about the same thing at a time.
CREATE UNIQUE INDEX one_pending_approval ON approvals (tenant_id, action, entity_id) WHERE status = 'pending';

-- What was asked never changes, only the answer (approval_locked already freezes answered requests).
CREATE FUNCTION guard_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (to_jsonb(NEW) - '{status,decided_by,decided_at,decision_note,single_approver}'::text[])
       <> (to_jsonb(OLD) - '{status,decided_by,decided_at,decision_note,single_approver}'::text[]) THEN
        RAISE EXCEPTION 'approval_request_is_fixed' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER approvals_guard BEFORE UPDATE ON approvals FOR EACH ROW EXECUTE FUNCTION guard_approval();
