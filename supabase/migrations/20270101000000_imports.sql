-- Import from spreadsheets with a dry run and undo (S-INV-06, S-CRM-01).
CREATE TABLE imports (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    kind text NOT NULL CHECK (kind IN ('works','contacts')),
    file_name text NOT NULL,
    columns jsonb NOT NULL,               -- the header row
    rows jsonb NOT NULL,                  -- the rest, until it is imported; then nothing stays here
    mapping jsonb NOT NULL,               -- {field: column number}
    options jsonb NOT NULL DEFAULT '{}',
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','done','undone')),
    created_count int NOT NULL DEFAULT 0,
    failed jsonb NOT NULL DEFAULT '[]',   -- rows that were left out, with why, to download and fix
    images jsonb NOT NULL DEFAULT '[]',   -- [{id, file}] works waiting for an image by file name
    kept_count int,                       -- after undo: rows somebody has used or changed since
    created_by uuid NOT NULL REFERENCES users,
    created_at timestamptz NOT NULL DEFAULT now(),
    done_at timestamptz,
    UNIQUE (tenant_id, id)
);
ALTER TABLE imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE imports FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON imports USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
GRANT SELECT, INSERT, UPDATE ON imports TO app;

ALTER TABLE artists ADD COLUMN import_id uuid, ADD FOREIGN KEY (tenant_id, import_id) REFERENCES imports (tenant_id, id);
ALTER TABLE artworks ADD COLUMN import_id uuid, ADD FOREIGN KEY (tenant_id, import_id) REFERENCES imports (tenant_id, id);
ALTER TABLE contacts ADD COLUMN import_id uuid, ADD COLUMN edited_at timestamptz, ADD FOREIGN KEY (tenant_id, import_id) REFERENCES imports (tenant_id, id);
CREATE INDEX artists_import_ix ON artists (import_id) WHERE import_id IS NOT NULL;
CREATE INDEX artworks_import_ix ON artworks (import_id) WHERE import_id IS NOT NULL;
CREATE INDEX contacts_import_ix ON contacts (import_id) WHERE import_id IS NOT NULL;

CREATE FUNCTION mark_contact_edited() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.edited_at := now(); RETURN NEW; END $$;
CREATE TRIGGER contacts_edited BEFORE UPDATE ON contacts FOR EACH ROW EXECUTE FUNCTION mark_contact_edited();

-- Records are archived, not deleted, except an imported one that nobody has touched.
CREATE FUNCTION guard_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.import_id IS NULL THEN RAISE EXCEPTION 'only_imports_are_undone' USING ERRCODE = 'check_violation'; END IF;
    RETURN OLD;
END $$;
CREATE TRIGGER artists_delete BEFORE DELETE ON artists FOR EACH ROW EXECUTE FUNCTION guard_delete();
CREATE TRIGGER artworks_delete BEFORE DELETE ON artworks FOR EACH ROW EXECUTE FUNCTION guard_delete();
CREATE TRIGGER contacts_delete BEFORE DELETE ON contacts FOR EACH ROW EXECUTE FUNCTION guard_delete();
GRANT DELETE ON artists, artworks, contacts TO app;

-- Removes what one import made, except records changed or used since. Returns how many stay.
CREATE FUNCTION undo_import(p_import uuid) RETURNS int LANGUAGE plpgsql AS $$
DECLARE r record; kept int := 0;
BEGIN
    FOR r IN SELECT id, version > 1 OR EXISTS (SELECT 1 FROM media m WHERE m.subject_type = 'artwork' AND m.subject_id = a.id)
                    OR EXISTS (SELECT 1 FROM short_links s WHERE s.target_id = a.id) AS used FROM artworks a WHERE import_id = p_import FOR UPDATE LOOP
        BEGIN
            IF r.used THEN kept := kept + 1; ELSE DELETE FROM artworks WHERE id = r.id; END IF;
        EXCEPTION WHEN foreign_key_violation THEN kept := kept + 1;
        END;
    END LOOP;
    FOR r IN SELECT id, edited_at IS NOT NULL AS used FROM contacts WHERE import_id = p_import FOR UPDATE LOOP
        BEGIN
            IF r.used THEN kept := kept + 1; ELSE DELETE FROM contacts WHERE id = r.id; END IF;
        EXCEPTION WHEN foreign_key_violation THEN kept := kept + 1;
        END;
    END LOOP;
    -- Artists the import added go when no work needs them; they are not counted, a name alone is no loss.
    FOR r IN SELECT id FROM artists WHERE import_id = p_import AND bio IS NULL AND birth_year IS NULL LOOP
        BEGIN
            DELETE FROM artists WHERE id = r.id;
        EXCEPTION WHEN foreign_key_violation THEN NULL;
        END;
    END LOOP;
    RETURN kept;
END $$;
