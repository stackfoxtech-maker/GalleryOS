import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";

export interface GalleryDetails {
  name: string;
  legal_name: string | null;
  pan: string | null;
  currency: string;
  languages: string[];
}

export interface LocationDetails {
  name: string;
  address: string | null;
  gstin: string | null;
  hours: string | null;
}

const LOCATION_COLUMNS = "id, name, kind, address, gstin, hours";

/**
 * S-SET-01: the gallery's identity, locations and defaults.
 * shortcut: changing the PAN or a GSTIN is audited but not re-verified, since there is no verification yet;
 * clear the verified badge here when the verification queue (S-ADM-02) lands.
 */
@Injectable()
export class SettingsService {
  constructor(private readonly db: Db) {}

  get(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      const gallery = (
        await tx.query("SELECT name, legal_name, pan, country, currency, languages FROM tenants WHERE id = app_tenant()")
      ).rows[0];
      const locations = (await tx.query(`SELECT ${LOCATION_COLUMNS} FROM locations WHERE kind IN ('gallery','storage') ORDER BY kind, name, id`))
        .rows as (LocationDetails & { id: string; kind: string })[];
      const galleries = locations.filter((l) => l.kind === "gallery");
      // "Incomplete setup items are listed" (S-SET-01).
      const missing = [
        !gallery.legal_name && "Legal name",
        !gallery.pan && "PAN",
        !locations.some((l) => l.gstin) && "A GSTIN on at least one location",
        galleries.some((l) => !l.address) && "Address for each gallery location",
        galleries.some((l) => !l.hours) && "Opening hours for each gallery location",
      ].filter(Boolean);
      return { gallery, locations, missing };
    });
  }

  update(actor: Actor, details: GalleryDetails) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      await tx.query(
        "UPDATE tenants SET name = $1, legal_name = $2, pan = $3, currency = $4, languages = $5 WHERE id = app_tenant()",
        [details.name, details.legal_name, details.pan, details.currency, details.languages],
      );
      await audit(tx, "tenant.update", "tenant", actor.tenantId!, details);
      return details;
    });
  }

  addLocation(actor: Actor, kind: "gallery" | "storage", details: LocationDetails) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      const id = uuidv7();
      const { rows } = await tx.query(
        `INSERT INTO locations (id, tenant_id, name, kind, address, gstin, hours)
         VALUES ($1, app_tenant(), $2, $3, $4, $5, $6) RETURNING ${LOCATION_COLUMNS}`,
        [id, details.name, kind, details.address, details.gstin, details.hours],
      );
      await audit(tx, "location.create", "location", id, { kind, ...details });
      return rows[0];
    });
  }

  updateLocation(actor: Actor, id: string, details: LocationDetails) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      const { rows } = await tx.query(
        `UPDATE locations SET name = $2, address = $3, gstin = $4, hours = $5
          WHERE id = $1 AND kind IN ('gallery','storage') RETURNING ${LOCATION_COLUMNS}`,
        [id, details.name, details.address, details.gstin, details.hours],
      );
      if (!rows[0]) throw new Problem(404, "not_found", "Not found");
      await audit(tx, "location.update", "location", id, details);
      return rows[0];
    });
  }
}
