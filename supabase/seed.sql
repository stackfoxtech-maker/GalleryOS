-- Local development only: `supabase db reset` runs this, production never does.
-- The API logs in as a role that cannot bypass row-level security (docs/runbooks/database-roles.md).
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gallery_api') THEN
        CREATE ROLE gallery_api LOGIN NOBYPASSRLS PASSWORD 'gallery_api_local';
    END IF;
END $$;
GRANT app TO gallery_api;
GRANT app_platform TO gallery_api WITH INHERIT FALSE, SET TRUE;
