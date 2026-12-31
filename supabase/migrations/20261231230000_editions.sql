-- Editions and multiples (S-INV-05). Numbered copies 1..edition_size keep getting a row only when something is known
-- about them; proofs always have one. Status is worked out from holds, invoices and retired_at, so it cannot disagree.
-- shortcut: a copy's own location comes with movements (consignments).
ALTER TABLE editions
    ADD COLUMN kind text NOT NULL DEFAULT 'numbered' CHECK (kind IN ('numbered','ap','hc')),
    ADD COLUMN price_minor bigint CHECK (price_minor >= 0),   -- NULL: the work's price
    ADD COLUMN retired_at timestamptz,
    ADD COLUMN retired_reason text,
    ADD CHECK ((retired_at IS NULL) = (retired_reason IS NULL)),
    DROP CONSTRAINT editions_artwork_id_copy_no_key,
    ADD UNIQUE (artwork_id, kind, copy_no);
GRANT UPDATE (price_minor, retired_at, retired_reason) ON editions TO app;

CREATE FUNCTION edition_label(kind text, copy_no int, edition_size int) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE kind WHEN 'numbered' THEN copy_no || '/' || edition_size ELSE upper(kind) || ' ' || copy_no END
$$;

-- A retired copy (destroyed, never printed) cannot be held or sold.
CREATE FUNCTION guard_retired_copy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM editions WHERE id = NEW.edition_id AND retired_at IS NOT NULL) THEN
        RAISE EXCEPTION 'copy_is_retired' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER holds_retired_copy BEFORE INSERT ON holds FOR EACH ROW EXECUTE FUNCTION guard_retired_copy();
CREATE TRIGGER invoice_lines_retired_copy BEFORE INSERT ON invoice_lines FOR EACH ROW WHEN (NEW.open_sale AND NEW.edition_id IS NOT NULL)
    EXECUTE FUNCTION guard_retired_copy();
