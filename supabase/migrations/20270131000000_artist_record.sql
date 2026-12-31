-- S-ART-01/02, CON-011: the artist record: relationship, contact, usual share, CV, press and the export block for all works.
ALTER TABLE artists
    ADD COLUMN death_year integer CHECK (death_year BETWEEN 1000 AND 2100),
    ADD COLUMN city text,
    ADD COLUMN website text CHECK (website ~ '^https?://'),
    ADD COLUMN instagram text CHECK (instagram ~ '^[A-Za-z0-9._]{1,30}$'),
    ADD COLUMN representation text NOT NULL DEFAULT 'shown' CHECK (representation IN ('represented','shown','former')),
    -- What the artist usually gets of a sale; each agreement has its own.
    ADD COLUMN artist_share_bps integer CHECK (artist_share_bps BETWEEN 0 AND 10000),
    ADD COLUMN contact_id uuid,
    -- The contact is the estate or a relative, not the artist.
    ADD COLUMN estate boolean NOT NULL DEFAULT false,
    -- By the gallery's own word: the platform's list (art_treasure_artists) counts as well.
    ADD COLUMN art_treasure boolean NOT NULL DEFAULT false,
    ADD COLUMN notes text,
    ADD CHECK (death_year >= birth_year),
    ADD FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts (tenant_id, id);
CREATE INDEX artists_contact_ix ON artists (tenant_id, contact_id) WHERE contact_id IS NOT NULL;

CREATE TABLE artist_entries (
    id uuid PRIMARY KEY,
    tenant_id uuid NOT NULL REFERENCES tenants (id),
    artist_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('solo_show','group_show','award','residency','education','collection','press')),
    title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
    place text,
    year integer CHECK (year BETWEEN 1000 AND 2100),
    url text CHECK (url ~ '^https?://'),
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (tenant_id, artist_id) REFERENCES artists (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX artist_entries_ix ON artist_entries (tenant_id, artist_id);
ALTER TABLE artist_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE artist_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON artist_entries USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
REVOKE ALL ON artist_entries FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON artist_entries TO app;

-- As before, with what the artist's public page now says, and the portrait.
CREATE OR REPLACE VIEW listed_artists AS
SELECT i.id AS identity_id, i.slug, r.id AS artist_id, r.tenant_id, r.name, r.birth_year, r.bio, r.created_at, g.slug AS gallery_slug, g.name AS gallery_name, g.city AS gallery_city, w.works,
       r.death_year, r.city, r.website, r.instagram, r.representation = 'represented' AS represented, m.storage_key AS portrait_key, m.alt_text AS portrait_alt, m.credit AS portrait_credit
  FROM artists r JOIN artist_identities i ON i.id = r.identity_id JOIN listed_galleries g ON g.tenant_id = r.tenant_id
  JOIN LATERAL (SELECT count(*)::int AS works FROM artworks a
                 WHERE a.tenant_id = r.tenant_id AND a.artist_id = r.id AND a.published_at IS NOT NULL AND a.status NOT IN ('draft','archived','returned')
                   AND NOT EXISTS (SELECT 1 FROM content_limits l WHERE l.target_type = 'artwork' AND l.target_id = a.id AND l.effect IN ('removed','restricted'))) w ON w.works > 0
  LEFT JOIN LATERAL (SELECT storage_key, alt_text, credit FROM media WHERE tenant_id = r.tenant_id AND subject_type = 'artist' AND subject_id = r.id AND kind = 'image' AND media_open(media)
                      ORDER BY sort_order, id LIMIT 1) m ON true;

-- The CV and press on the public page, said once when several galleries wrote the same.
CREATE VIEW listed_artist_entries AS
SELECT DISTINCT ON (l.slug, e.kind, e.year, lower(e.title)) l.slug, e.kind, e.year, e.title, e.place, e.url
  FROM listed_artists l JOIN artist_entries e ON e.tenant_id = l.tenant_id AND e.artist_id = l.artist_id
 ORDER BY l.slug, e.kind, e.year, lower(e.title), l.created_at;
REVOKE ALL ON listed_artist_entries FROM anon, authenticated;
GRANT SELECT ON listed_artist_entries TO app;

-- As before; the export block also counts for every work of an artist whom the gallery marked as an art treasure.
CREATE OR REPLACE FUNCTION public.guard_invoice()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE l record;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.status <> 'draft' THEN RAISE EXCEPTION 'issued_invoice_is_immutable' USING ERRCODE = 'check_violation'; END IF;
        RETURN OLD;
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'draft' THEN RAISE EXCEPTION 'issue_from_draft_only' USING ERRCODE = 'check_violation'; END IF;
        RETURN NEW;
    END IF;
    -- After issue only the status moves on. Generated columns are not computed yet in a BEFORE trigger, so skip them.
    IF OLD.status <> 'draft' THEN
        IF NEW.status = 'draft' OR (to_jsonb(NEW) - '{status,tax_minor,total_minor}'::text[])
                                   <> (to_jsonb(OLD) - '{status,tax_minor,total_minor}'::text[]) THEN
            RAISE EXCEPTION 'issued_invoice_is_immutable' USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.status = 'draft' THEN RETURN NEW; END IF;

    -- Issuing.
    SELECT count(*) AS n, coalesce(sum(taxable_minor), 0) AS taxable, coalesce(sum(cgst_minor), 0) AS cgst,
           coalesce(sum(sgst_minor), 0) AS sgst, coalesce(sum(igst_minor), 0) AS igst,
           bool_or(hsn IS NULL OR tax_rate_bps IS NULL) AS untaxed
      INTO l FROM invoice_lines WHERE invoice_id = NEW.id;
    IF l.n = 0 OR (l.taxable, l.cgst, l.sgst, l.igst) IS DISTINCT FROM (NEW.taxable_minor::numeric, NEW.cgst_minor::numeric, NEW.sgst_minor::numeric, NEW.igst_minor::numeric) THEN
        RAISE EXCEPTION 'totals_do_not_match_lines' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.kind = 'tax_invoice' THEN
        IF NEW.gstin IS NOT NULL AND (l.untaxed OR NEW.place_of_supply IS NULL) THEN
            RAISE EXCEPTION 'tax_incomplete' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.currency = 'INR' AND l.taxable + l.cgst + l.sgst + l.igst > legal_limit('pan_required_above') AND NEW.buyer_tax_id_kind IS NULL THEN
            RAISE EXCEPTION 'pan_required' USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.supply_type = 'export' AND EXISTS (SELECT 1 FROM invoice_lines x JOIN artworks a ON a.id = x.artwork_id JOIN artists r ON r.id = a.artist_id
                WHERE x.invoice_id = NEW.id AND (a.export_restriction <> 'none' OR r.art_treasure OR art_treasure(r.name))) THEN
            RAISE EXCEPTION 'export_blocked' USING ERRCODE = 'check_violation';
        END IF;
        INSERT INTO compliance_flags (id, tenant_id, invoice_id, code)
        SELECT gen_random_uuid(), NEW.tenant_id, NEW.id, 'resale_share_review'
         WHERE EXISTS (SELECT 1 FROM invoice_lines x JOIN artworks a ON a.id = x.artwork_id
                        WHERE x.invoice_id = NEW.id AND a.is_resale AND a.is_original
                          AND a.category IN ('painting','sculpture','drawing') AND x.taxable_minor > legal_limit('resale_share_above'));
    END IF;
    RETURN NEW;
END $function$;
