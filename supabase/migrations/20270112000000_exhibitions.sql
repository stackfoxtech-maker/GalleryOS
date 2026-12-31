-- Exhibitions: the project's details, works checklist and public page (bible §7.4, §10.4, §16.6; S-EXH-02, S-PUB-08, S-PUB-09).
-- shortcut: no stage gates, tasks, budget, loans or guests yet; those are R2 and add their own tables.

CREATE TABLE exhibitions (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    starts_on date NOT NULL,
    ends_on date NOT NULL,
    preview_on date,                                   -- visitors see the works from this day; without one, from the first
    opening_at timestamptz,                            -- the opening evening
    curator text,
    statement text,
    credits text,
    place_id text,                                     -- one of the gallery's public places (gallery_profiles.places)
    venue_name text,                                   -- somewhere else, or that place as it was when the show was saved
    venue_address text,
    venue_city text,
    venue_timezone text NOT NULL DEFAULT 'Asia/Kolkata',
    published_at timestamptz,
    cancelled_at timestamptz,
    version int NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    CHECK (ends_on >= starts_on),
    CHECK (preview_on <= starts_on),
    CHECK (published_at IS NULL OR cancelled_at IS NULL)
);
CREATE INDEX exhibitions_tenant_ix ON exhibitions (tenant_id, starts_on DESC);
CREATE INDEX exhibitions_public_ix ON exhibitions (ends_on) WHERE published_at IS NOT NULL;

CREATE TABLE exhibition_works (
    tenant_id uuid NOT NULL,
    exhibition_id uuid NOT NULL,
    edition_id uuid NOT NULL,
    position int NOT NULL,
    PRIMARY KEY (exhibition_id, edition_id),
    FOREIGN KEY (tenant_id, exhibition_id) REFERENCES exhibitions (tenant_id, id),
    FOREIGN KEY (tenant_id, edition_id) REFERENCES editions (tenant_id, id)
);
CREATE INDEX exhibition_works_edition_ix ON exhibition_works (tenant_id, edition_id);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['exhibitions','exhibition_works'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
    END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON exhibitions TO app;
GRANT SELECT, INSERT, UPDATE, DELETE ON exhibition_works TO app;
GRANT SELECT ON exhibitions, exhibition_works TO app_worker;

-- The day it is (or was at p_at) where the show is. A time zone this server does not know must not break the list for everyone else.
CREATE FUNCTION today_in(p_timezone text, p_at timestamptz DEFAULT now()) RETURNS date LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
    RETURN (p_at AT TIME ZONE p_timezone)::date;
EXCEPTION WHEN invalid_parameter_value THEN
    RETURN (p_at AT TIME ZONE 'Asia/Kolkata')::date;
END $$;

CREATE VIEW listed_shows AS
SELECT s.id, s.tenant_id, s.slug, s.title, s.curator, s.statement, s.credits, s.starts_on, s.ends_on, s.preview_on, s.opening_at, s.published_at,
       g.slug AS gallery_slug, g.name AS gallery_name, g.verification_level, v.place, v.place->>'city' AS city, d.today,
       CASE WHEN d.today < s.starts_on THEN 'upcoming' WHEN d.today > s.ends_on THEN 'past' ELSE 'open' END AS state,
       d.today >= coalesce(s.preview_on, s.starts_on) AS works_shown,
       today_in(v.place->>'timezone', s.opening_at) = d.today AS opens_today,
       m.storage_key AS image_key, m.alt_text AS image_alt
  FROM exhibitions s
  JOIN listed_galleries g ON g.tenant_id = s.tenant_id
 CROSS JOIN LATERAL (SELECT coalesce(
        (SELECT x - 'id' FROM jsonb_array_elements(g.places) x WHERE x->>'id' = s.place_id AND x->>'address' <> '' LIMIT 1),
        jsonb_build_object('name', s.venue_name, 'address', s.venue_address, 'city', s.venue_city, 'timezone', s.venue_timezone, 'hours', '{}'::jsonb, 'closed', '[]'::jsonb, 'access', '[]'::jsonb)) AS place) v
 CROSS JOIN LATERAL (SELECT today_in(v.place->>'timezone') AS today) d
  LEFT JOIN LATERAL (SELECT storage_key, alt_text FROM media WHERE tenant_id = s.tenant_id AND subject_type = 'show' AND subject_id = s.id AND kind = 'image'
                      ORDER BY sort_order, id LIMIT 1) m ON true
 WHERE s.published_at IS NOT NULL AND s.cancelled_at IS NULL;

-- S-PUB-09 "preview gating is enforced on the server": before its preview day a show's works are not in here at all.
CREATE VIEW listed_show_works AS
SELECT s.id AS show_id, x.position, w.*
  FROM (SELECT ew.exhibition_id, e.artwork_id, min(ew.position) AS position FROM exhibition_works ew JOIN editions e ON e.id = ew.edition_id GROUP BY 1, 2) x
  JOIN listed_shows s ON s.id = x.exhibition_id AND s.works_shown
  JOIN listed_works w ON w.id = x.artwork_id;

-- The other pictures of a listed show.
CREATE VIEW listed_show_images AS
SELECT s.id AS show_id, m.storage_key AS image_key, m.alt_text AS image_alt, m.credit, m.width_px, m.height_px, m.sort_order, m.id
  FROM listed_shows s JOIN media m ON m.tenant_id = s.tenant_id AND m.subject_type = 'show' AND m.subject_id = s.id AND m.kind = 'image';
GRANT SELECT ON listed_shows, listed_show_works, listed_show_images TO app, app_platform;
