-- Inventory: artists, artworks and their images (bible §26.3 section 2; S-ART-01/02, S-INV-01 to 04, S-PUB-03).
-- Beyond the bible: artworks.slug (the public /artwork/{slug} address, unique across galleries, never changes)
-- and artworks.about (the text on the public page). Images are stored in Cloudinary as private
-- ("authenticated") assets; media.storage_key is the Cloudinary public id (ADR 0002).
-- shortcut: editions (S-INV-05), price history, the artist identity (identity_id) and media roles, visibility
-- and video come with their own screens.

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE TABLE artists (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    identity_id uuid,
    name text NOT NULL,
    birth_year int CHECK (birth_year BETWEEN 1000 AND 2100),
    bio text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id)
);
CREATE INDEX artists_name_ix ON artists (tenant_id, lower(name));

CREATE TABLE artworks (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    artist_id uuid NOT NULL,
    inventory_no text NOT NULL,
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    title text NOT NULL,
    year_made int CHECK (year_made BETWEEN 1000 AND 2100),
    medium text,
    about text,
    category text NOT NULL DEFAULT 'other' CHECK (category IN
        ('painting','drawing','sculpture','print','photograph','textile','ceramic','digital','other')),
    is_original boolean NOT NULL DEFAULT true,
    is_resale boolean NOT NULL DEFAULT false,
    export_restriction text NOT NULL DEFAULT 'none'
        CHECK (export_restriction IN ('none','antiquity','art_treasure')),
    height_mm int CHECK (height_mm > 0),
    width_mm int CHECK (width_mm > 0),
    depth_mm int CHECK (depth_mm > 0),
    edition_size int NOT NULL DEFAULT 1 CHECK (edition_size >= 1),
    status text NOT NULL DEFAULT 'draft' CHECK (status IN
        ('draft','available','on_hold','reserved','sold','on_loan',
         'not_for_sale','returned','archived')),
    ownership text NOT NULL DEFAULT 'owned'
        CHECK (ownership IN ('owned','consigned','loan_in')),
    retail_price_minor bigint CHECK (retail_price_minor >= 0),
    cost_price_minor bigint CHECK (cost_price_minor >= 0),
    currency char(3) NOT NULL DEFAULT 'INR',
    price_visibility text NOT NULL DEFAULT 'on_request'
        CHECK (price_visibility IN ('public','band','on_request','hidden')),
    ai_declaration text NOT NULL DEFAULT 'none'
        CHECK (ai_declaration IN ('none','assisted','generated')),
    published_at timestamptz,
    custom jsonb NOT NULL DEFAULT '{}',
    version int NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, inventory_no),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, artist_id) REFERENCES artists (tenant_id, id)
);
CREATE INDEX artworks_status_ix ON artworks (tenant_id, status);
CREATE INDEX artworks_title_trgm ON artworks USING gin (title extensions.gin_trgm_ops);
CREATE INDEX artworks_artist_ix ON artworks (tenant_id, artist_id);

CREATE TABLE media (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants,
    subject_type text NOT NULL CHECK (subject_type IN
        ('artwork','artist','show','gallery','condition','publication')),
    subject_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('image','video','audio','model_3d','file')),
    storage_key text NOT NULL UNIQUE,
    sha256 bytea NOT NULL,
    width_px int,
    height_px int,
    alt_text text,
    credit text,
    rights_status text NOT NULL DEFAULT 'unknown'
        CHECK (rights_status IN ('owned','licensed','artist_permission','unknown')),
    rights_expires_on date,
    sort_order int NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id)
);
CREATE INDEX media_subject_ix ON media (tenant_id, subject_type, subject_id, sort_order);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['artists','artworks','media'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant())'
                       ' WITH CHECK (tenant_id = app_tenant())', t);
    END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON artists, artworks TO app;
GRANT SELECT, INSERT, UPDATE, DELETE ON media TO app;
GRANT SELECT ON artists, artworks, media TO app_worker, app_platform;

-- S-PUB-03: visitors have no gallery, so the public artwork page reads through this owner-run function. It
-- returns only what a visitor may see: nothing for unpublished works or suspended galleries, no cost, and no
-- price unless the gallery shows it. A published work that was archived comes back as {"gone": true} (410).
CREATE FUNCTION public_artwork(p_slug text, p_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN a.status IN ('archived','returned') THEN jsonb_build_object('gone', true) ELSE
        jsonb_build_object(
            'slug', a.slug, 'title', a.title, 'year_made', a.year_made, 'medium', a.medium, 'about', a.about,
            'category', a.category, 'height_mm', a.height_mm, 'width_mm', a.width_mm, 'depth_mm', a.depth_mm,
            'edition_size', a.edition_size, 'status', a.status, 'ai_declaration', a.ai_declaration,
            'price', CASE WHEN a.price_visibility = 'public' AND a.status = 'available'
                          THEN jsonb_build_object('minor', a.retail_price_minor, 'currency', a.currency) END,
            'artist', jsonb_build_object('name', r.name, 'birth_year', r.birth_year, 'bio', r.bio),
            'gallery', jsonb_build_object('name', t.name, 'slug', t.slug),
            'images', coalesce((SELECT jsonb_agg(jsonb_build_object('key', m.storage_key, 'width', m.width_px,
                                    'height', m.height_px, 'alt', m.alt_text, 'credit', m.credit)
                                ORDER BY m.sort_order, m.id)
                       FROM public.media m WHERE m.tenant_id = a.tenant_id AND m.subject_type = 'artwork'
                        AND m.subject_id = a.id AND m.kind = 'image'), '[]'::jsonb))
    END
    FROM public.artworks a
    JOIN public.artists r ON r.tenant_id = a.tenant_id AND r.id = a.artist_id
    JOIN public.tenants t ON t.id = a.tenant_id
    WHERE (a.slug = p_slug OR a.id = p_id) AND a.published_at IS NOT NULL AND a.status <> 'draft'
      AND t.status NOT IN ('suspended','closed')
$$;
REVOKE ALL ON FUNCTION public_artwork(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public_artwork(text, uuid) TO app;
