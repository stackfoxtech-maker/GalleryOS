-- How often a listed work's page was opened, for the dashboard and the "Works viewed" report (event artwork_viewed).
-- One number a day per work: nothing says who looked.
CREATE TABLE artwork_views (
    tenant_id uuid NOT NULL REFERENCES tenants,
    artwork_id uuid NOT NULL,
    day date NOT NULL,                                 -- in India
    views int NOT NULL DEFAULT 1 CHECK (views > 0),
    PRIMARY KEY (tenant_id, artwork_id, day),
    FOREIGN KEY (tenant_id, artwork_id) REFERENCES artworks (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX artwork_views_day_ix ON artwork_views (tenant_id, day);
ALTER TABLE artwork_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE artwork_views FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON artwork_views USING (tenant_id = app_tenant());
GRANT SELECT ON artwork_views TO app;

-- The visitor's page says so. Someone who works at the gallery is not counted, nor a work that is not listed.
CREATE FUNCTION artwork_viewed(p_slug text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    INSERT INTO public.artwork_views AS v (tenant_id, artwork_id, day)
    SELECT l.tenant_id, l.id, (now() AT TIME ZONE 'Asia/Kolkata')::date FROM public.listed_works l
     WHERE l.slug = p_slug AND NOT EXISTS (SELECT 1 FROM public.memberships m WHERE m.tenant_id = l.tenant_id AND m.user_id = public.app_user())
    ON CONFLICT (tenant_id, artwork_id, day) DO UPDATE SET views = v.views + 1;
$$;
REVOKE ALL ON FUNCTION artwork_viewed(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION artwork_viewed(text) TO app;
