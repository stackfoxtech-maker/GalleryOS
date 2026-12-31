-- Delivery challans and where each copy is (S-CSG-03, INV-004; bible §17.2, §26.3 sections 3 and 6, rule MG-5).
-- Beyond the bible: a challan lists its works with value and condition (challan_items), and says when they are due back.
INSERT INTO permissions (key, description) VALUES
    ('consignment.challan.read', 'View delivery challans'), ('consignment.challan.write', 'Create delivery challans and record returns');
INSERT INTO role_permissions (role_id, permission_key, mode, scope)
SELECT r.id, k.key, 'allow', r.default_scope FROM roles r JOIN permissions k ON k.key LIKE 'consignment.challan.%'
 WHERE r.tenant_id IS NULL AND (r.code IN ('OWN','DIR','MGR','REG','FIN') OR r.code = 'TEC' AND k.key = 'consignment.challan.read');

CREATE TABLE challans (                   -- a challan never records a sale
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    direction text NOT NULL CHECK (direction IN ('inward','outward')),
    number text NOT NULL,
    reason text NOT NULL CHECK (reason IN ('consignment','approval','fair','loan','return','other')),
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','part_returned','closed','converted','cancelled')),
    issued_on date NOT NULL,
    due_back_on date,
    consignment_id uuid,
    party_name text NOT NULL,
    party_address text,
    party_gstin text,
    party_location_id uuid NOT NULL,      -- where the works are while with them
    location_id uuid NOT NULL,            -- the gallery's own place they arrive at or leave
    gallery_name text NOT NULL,           -- the gallery as printed, like on an invoice
    gallery_address text,
    gstin text,
    their_reference text,                 -- the sender's own challan number
    e_way_bill text CHECK (e_way_bill ~ '^[0-9]{12}$'),
    transport text,
    note text,
    created_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE NULLS NOT DISTINCT (tenant_id, gstin, direction, number),
    CHECK (due_back_on >= issued_on),
    CHECK (reason <> 'return' OR direction = 'outward'),
    CHECK (reason <> 'fair' OR direction = 'outward'),
    FOREIGN KEY (tenant_id, consignment_id) REFERENCES consignments (tenant_id, id),
    FOREIGN KEY (tenant_id, party_location_id) REFERENCES locations (tenant_id, id),
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
CREATE INDEX challans_list_ix ON challans (tenant_id, status, id);

CREATE TABLE challan_items (
    tenant_id uuid NOT NULL,
    challan_id uuid NOT NULL,
    edition_id uuid NOT NULL,
    position int NOT NULL,
    description text NOT NULL,
    hsn text,
    value_minor bigint CHECK (value_minor >= 0),
    condition text,
    awaited boolean NOT NULL,             -- still to come back (outward) or to go back (inward)
    returned_on date,
    return_condition text,
    invoice_id uuid,                      -- sold instead of returned
    PRIMARY KEY (challan_id, edition_id),
    CHECK (awaited = false OR returned_on IS NULL AND invoice_id IS NULL),
    FOREIGN KEY (tenant_id, challan_id) REFERENCES challans (tenant_id, id),
    FOREIGN KEY (tenant_id, edition_id) REFERENCES editions (tenant_id, id),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoices (tenant_id, id)
);
CREATE INDEX challan_items_edition_ix ON challan_items (edition_id);

-- The state of a challan follows from its works.
CREATE FUNCTION challan_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE challans c SET status = CASE WHEN n.waiting = n.works THEN 'open' WHEN n.waiting > 0 THEN 'part_returned' WHEN n.sold = n.works THEN 'converted' ELSE 'closed' END
      FROM (SELECT count(*) AS works, count(*) FILTER (WHERE awaited) AS waiting, count(*) FILTER (WHERE invoice_id IS NOT NULL) AS sold FROM challan_items WHERE challan_id = NEW.challan_id) n
     WHERE c.id = NEW.challan_id AND c.status <> 'cancelled';
    RETURN NULL;
END $$;
CREATE TRIGGER challan_items_state AFTER UPDATE ON challan_items FOR EACH ROW EXECUTE FUNCTION challan_state();

CREATE TABLE movements (                  -- where a copy is follows from these rows
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    edition_id uuid NOT NULL,
    from_location_id uuid,
    to_location_id uuid NOT NULL,
    reason text NOT NULL CHECK (reason IN ('intake','display','storage','framing','conservation','photography','fair','loan_out','delivery','return','correction')),
    completed_at timestamptz NOT NULL,    -- shortcut: only moves that happened, planned ones come with the movement log (R2)
    handled_by uuid REFERENCES users,
    challan_id uuid,
    note text,
    FOREIGN KEY (tenant_id, edition_id) REFERENCES editions (tenant_id, id),
    FOREIGN KEY (tenant_id, from_location_id) REFERENCES locations (tenant_id, id),
    FOREIGN KEY (tenant_id, to_location_id) REFERENCES locations (tenant_id, id),
    FOREIGN KEY (tenant_id, challan_id) REFERENCES challans (tenant_id, id)
);
CREATE INDEX movements_latest_ix ON movements (edition_id, completed_at DESC, id DESC);

CREATE VIEW current_locations WITH (security_invoker = true) AS
    SELECT DISTINCT ON (m.edition_id) m.tenant_id, m.edition_id, m.to_location_id AS location_id, m.completed_at, m.challan_id, l.name, l.kind IN ('gallery','storage') AS here
      FROM movements m JOIN locations l ON l.id = m.to_location_id
     ORDER BY m.edition_id, m.completed_at DESC, m.id DESC;

-- S-CSG-03: every outward movement without a sale has a challan.
CREATE FUNCTION guard_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.challan_id IS NULL AND NOT EXISTS (SELECT 1 FROM locations WHERE id = NEW.to_location_id AND kind IN ('gallery','storage'))
       AND NOT (NEW.reason = 'delivery' AND EXISTS (SELECT 1 FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id WHERE l.edition_id = NEW.edition_id AND l.open_sale AND i.status <> 'draft')) THEN
        RAISE EXCEPTION 'movement_needs_challan' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER movements_guard BEFORE INSERT ON movements FOR EACH ROW EXECUTE FUNCTION guard_movement();

DO $$ DECLARE t text; BEGIN
    FOREACH t IN ARRAY ARRAY['challans','challan_items','movements'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
        EXECUTE format('GRANT SELECT, INSERT ON %I TO app', t);
    END LOOP;
END $$;
GRANT SELECT ON current_locations TO app;
-- What was written down stays; only what happens afterwards is added.
GRANT UPDATE (status, e_way_bill, transport) ON challans TO app;
GRANT UPDATE (awaited, returned_on, return_condition, invoice_id) ON challan_items TO app;
