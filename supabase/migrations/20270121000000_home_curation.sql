-- S-ADM-06, HOM-002, HOM-003, HOM-018: the home page as versions. The newest one whose time has come is live, so a
-- scheduled change needs no job, and rolling back is publishing an older version again.
CREATE TABLE home_versions (
    id uuid PRIMARY KEY,
    layout jsonb NOT NULL CHECK (jsonb_typeof(layout) = 'object'),
    note text CHECK (length(note) <= 500),
    revision int NOT NULL DEFAULT 1,
    created_by uuid NOT NULL REFERENCES users (id),
    created_at timestamptz NOT NULL DEFAULT now(),
    goes_live_at timestamptz, -- null: a draft
    published_by uuid REFERENCES users (id),
    published_at timestamptz,
    cancelled_at timestamptz,
    CHECK ((goes_live_at IS NULL) = (published_at IS NULL) AND (goes_live_at IS NULL) = (published_by IS NULL)),
    CHECK (goes_live_at >= published_at),
    CHECK (cancelled_at IS NULL OR cancelled_at < goes_live_at)
);
CREATE UNIQUE INDEX home_versions_one_draft ON home_versions ((true)) WHERE goes_live_at IS NULL;
CREATE INDEX home_versions_live_ix ON home_versions (goes_live_at DESC, published_at DESC) WHERE cancelled_at IS NULL;

CREATE FUNCTION guard_home_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.goes_live_at IS NULL THEN
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;
    -- What was published stays as it was; one that is still to come can be called off.
    IF TG_OP = 'DELETE' OR OLD.cancelled_at IS NOT NULL OR OLD.goes_live_at <= now() OR NEW.cancelled_at IS NULL
       OR (to_jsonb(NEW) - 'cancelled_at') <> (to_jsonb(OLD) - 'cancelled_at') THEN
        RAISE EXCEPTION 'published_home_version' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER home_versions_guard BEFORE UPDATE OR DELETE ON home_versions FOR EACH ROW EXECUTE FUNCTION guard_home_version();

ALTER TABLE home_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE home_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_all ON home_versions TO app_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON home_versions TO app_platform;

-- What visitors see now; nothing about drafts or what is to come.
CREATE FUNCTION home_layout() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT layout FROM public.home_versions WHERE goes_live_at <= now() AND cancelled_at IS NULL ORDER BY goes_live_at DESC, published_at DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION guard_home_version(), home_layout() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION home_layout() TO app, app_platform;
