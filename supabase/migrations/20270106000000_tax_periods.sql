-- Tax and accounting exports (S-FIN-03; bible §29.3): a month is locked once its returns are filed.
-- Locking covers the whole gallery: the ledger is one book, whatever GSTIN a document was issued under.
CREATE TABLE tax_periods (
    tenant_id uuid NOT NULL REFERENCES tenants,
    month date NOT NULL CHECK (extract(day FROM month) = 1),
    locked_by uuid NOT NULL REFERENCES users,
    locked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, month)
);
ALTER TABLE tax_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_periods FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tax_periods USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
GRANT SELECT, INSERT ON tax_periods TO app; -- for good: a filed return is not filed again

CREATE FUNCTION guard_tax_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.month + interval '1 month' > now() AT TIME ZONE 'Asia/Kolkata' THEN
        RAISE EXCEPTION 'month_not_over' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER tax_periods_guard BEFORE INSERT ON tax_periods FOR EACH ROW EXECUTE FUNCTION guard_tax_period();

-- The first day a gallery's books are still open; everything before a locked month is closed with it.
CREATE FUNCTION books_open_from(p_tenant uuid) RETURNS date LANGUAGE sql STABLE AS $$
    SELECT coalesce((max(month) + interval '1 month')::date, '-infinity') FROM tax_periods WHERE tenant_id = p_tenant
$$;
-- "Later changes go to the next period": the API dates them; this only makes sure.
CREATE FUNCTION guard_ledger_day() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.entry_on < books_open_from(NEW.tenant_id) THEN RAISE EXCEPTION 'period_locked' USING ERRCODE = 'check_violation'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER ledger_entries_open BEFORE INSERT ON ledger_entries FOR EACH ROW EXECUTE FUNCTION guard_ledger_day();

INSERT INTO legal_limits VALUES
    ('b2cl_above', '2017-07-01', 25000000, 'CGST Rules r.59(4); confirm with CA'),
    ('b2cl_above', '2024-08-01', 10000000, 'CGST Rules r.59(4), Notification 12/2024; confirm with CA');
