import { Injectable } from "@nestjs/common";
import { hasPermission, requirePermission } from "../access/access.js";
import { Db, type Actor } from "../db/db.service.js";
import { sizeOf } from "../inventory/describe.js";
import { linkFor, qrOf } from "../linkhub/short-links.service.js";
import { priceOf } from "./document.js";
import { sourceWorks, type QuickInput } from "./publications.service.js";

export const LABELS = ["wall", "tag", "crate"] as const;
type LabelKind = (typeof LABELS)[number];

/** §20.8: one code per place, so a scan of the wall is told apart from one in the storage. */
const PLACES: Record<LabelKind, { channel: string; placement: string }> = {
  wall: { channel: "wall", placement: "label" },
  tag: { channel: "storage", placement: "tag" },
  crate: { channel: "storage", placement: "crate" },
};

/** S-INV-08: what to print on wall labels, inventory tags and crates. A work's codes never change, so a label can be printed again. */
@Injectable()
export class LabelsService {
  constructor(private readonly db: Db) {}

  make(actor: Actor, input: Pick<QuickInput, "works" | "show_id"> & { kind: LabelKind; price: boolean; language: "en" | "hi" }) {
    return this.db.tx(actor, async (tx) => {
      // The bible names technicians too: they move works but do not manage links.
      if (!(await hasPermission(tx, "inventory.location.write"))) await requirePermission(tx, "inventory.link.write");
      const price = input.price && input.kind === "wall";
      if (price) await requirePermission(tx, "inventory.price.read");
      const works = await sourceWorks(tx, { ...input, copy: null });
      const shown = new Set((await tx.query<{ id: string }>("SELECT id FROM unnest($1::uuid[]) id WHERE public_artwork(NULL, id)->>'slug' IS NOT NULL", [works.map((w) => w.id)])).rows.map((r) => r.id));
      const labels = [];
      for (const w of works) {
        const { link } = await linkFor(tx, { targetType: "artwork", targetId: w.id, ...PLACES[input.kind] });
        labels.push({
          id: w.id,
          inventory_no: w.inventory_no,
          artist: w.artist,
          birth_year: w.birth_year,
          title: w.title,
          year_made: w.year_made,
          medium: w.medium,
          size: sizeOf(w),
          edition_size: w.edition_size,
          copy: w.copy,
          about: w.about,
          // A label is for everyone who walks past: a price on request is not written on it.
          price: price ? priceOf(w, { prices: "retail", trade_bps: 0, currency: null, rate: null }, false, "price_list") : null,
          url: link.url,
          qr: await qrOf(link.code, input.language === "hi" ? "hi" : undefined),
          public: shown.has(w.id),
        });
      }
      const gallery = (await tx.query("SELECT t.name, g.phone FROM tenants t LEFT JOIN gallery_profiles g ON g.tenant_id = t.id WHERE t.id = app_tenant()")).rows[0];
      return { gallery, labels };
    });
  }
}
