import { Injectable } from "@nestjs/common";
import QRCode from "qrcode";
import { requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { imageUrl } from "../inventory/cloudinary.js";
import { newCode } from "./code.js";
import { publicLinks } from "./links.service.js";
import { readSun, tagKeys } from "./sdm.js";

export const TARGET_TYPES = ["artwork", "artist", "show", "gallery"] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export interface NewShortLink {
  targetType: TargetType;
  targetId: string;
  channel: string | null;
  placement: string | null;
}

interface Row {
  code: string;
  target_type: TargetType;
  target_id: string;
  channel: string | null;
  placement: string | null;
  created_at: Date;
}

interface Opened {
  tenant_id: string;
  gallery_name: string;
  target_type: TargetType;
  target_id: string;
  channel?: string | null;
  placement?: string | null;
}

/** What checking a secure tap found; the story page says what each means. */
export type Verdict = "genuine" | "replayed" | "retired" | "unregistered" | "invalid";

const COLUMNS = "code, target_type, target_id, channel, placement, created_at";
export const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|curl|wget|python|headless/i;

// nfc_url is what a plain NFC tag holds; ?src=nfc tells taps apart from QR scans and typed visits.
const view = (row: Row) => ({
  ...row,
  url: `${config.publicWebUrl}/s/${row.code}`,
  nfc_url: `${config.publicWebUrl}/s/${row.code}?src=nfc`,
});

/** One link per target, channel and placement (bible §20.8): asking again returns the existing link. */
export async function linkFor(tx: Tx, input: NewShortLink) {
  const key = [input.targetType, input.targetId, input.channel, input.placement];
  for (let attempt = 0; attempt < 5; attempt++) {
    const found = await tx.query<Row>(
      `SELECT ${COLUMNS} FROM short_links WHERE target_type = $1 AND target_id = $2
          AND channel IS NOT DISTINCT FROM $3 AND placement IS NOT DISTINCT FROM $4`,
      key,
    );
    if (found.rows[0]) return { link: view(found.rows[0]), created: false };
    // A taken code or a concurrent insert of the same link inserts nothing; look again and retry.
    const inserted = await tx.query<Row>(
      `INSERT INTO short_links (code, tenant_id, target_type, target_id, channel, placement, created_by)
       VALUES ($5, app_tenant(), $1, $2, $3, $4, app_user())
       ON CONFLICT DO NOTHING RETURNING ${COLUMNS}`,
      [...key, newCode()],
    );
    if (inserted.rows[0]) return { link: view(inserted.rows[0]), created: true };
  }
  throw new Error("could not allocate a short link code");
}

/** The QR of a printed label. It carries src=qr so scans are told apart from typed or tapped visits. */
export const qrOf = (code: string, lang?: "hi") => QRCode.toString(`${config.publicWebUrl}/s/${code}?src=qr${lang ? `&lang=${lang}` : ""}`, { type: "svg", errorCorrectionLevel: "Q", margin: 4 });

/** Where a link to an artist, a show or the gallery leads, while it is public. */
async function publicPage(tx: Tx, row: Opened): Promise<string | null> {
  const [path, query] = {
    artwork: ["", null] as const,
    artist: ["/artist/", "SELECT slug FROM listed_artists WHERE artist_id = $1 AND tenant_id = $2"] as const,
    show: ["/show/", "SELECT slug FROM listed_shows WHERE id = $1 AND tenant_id = $2"] as const,
    gallery: ["/g/", "SELECT slug FROM listed_galleries WHERE id = $1 AND tenant_id = $2"] as const,
  }[row.target_type];
  const slug = query && (await tx.query<{ slug: string }>(query, [row.target_id, row.tenant_id])).rows[0]?.slug;
  return slug ? path + slug : null;
}

@Injectable()
export class ShortLinksService {
  constructor(private readonly db: Db) {}

  create(actor: Actor, input: NewShortLink) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.link.write");
      const table = { artwork: "artworks", artist: "artists", show: "exhibitions", gallery: "gallery_profiles" }[input.targetType];
      if (!(await tx.query(`SELECT 1 FROM ${table} WHERE id = $1 AND tenant_id = app_tenant()`, [input.targetId])).rowCount) {
        throw new Problem(400, "invalid_request", "The request is not valid", `target_id is not one of this gallery's ${table}`);
      }
      return linkFor(tx, input);
    });
  }

  list(actor: Actor, targetType: TargetType, targetId: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const { rows } = await tx.query<Row & { opens: number; last_opened: Date | null }>(
        `SELECT ${COLUMNS}, e.opens, e.last_opened FROM short_links l,
                LATERAL (SELECT count(*)::int AS opens, max(at) AS last_opened FROM link_events WHERE code = l.code AND kind = 'scan' AND NOT is_bot) e
          WHERE target_type = $1 AND target_id = $2 ORDER BY created_at`,
        [targetType, targetId],
      );
      return rows.map(view);
    });
  }

  qrSvg(actor: Actor, code: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const { rowCount } = await tx.query("SELECT 1 FROM short_links WHERE code = $1", [code]);
      if (!rowCount) throw new Problem(404, "short_link_not_found", "No such short link");
      return qrOf(code);
    });
  }

  /**
   * A visitor opens /s/{code}: record the scan and say what the story page shows. A tap on a secure tag also
   * carries e and c; those are checked here, and the database decides whether the counter went up.
   */
  async open(code: string, src: unknown, userAgent: string, e?: unknown, c?: unknown) {
    const isBot = BOT.test(userAgent);
    const secure = e !== undefined || c !== undefined;
    const row = await this.db.tx({}, async (tx) => {
      if (!secure) {
        const source = src === "qr" || src === "nfc" ? src : "direct";
        const { rows } = await tx.query<Opened>(
          "SELECT * FROM open_short_link($1, $2, $3)",
          [code, source, isBot],
        );
        return rows[0];
      }
      const keys = tagKeys(config.nfcMasterKey, code);
      const tap = readSun(e, c, keys.meta, keys.file);
      const { rows } = await tx.query<Opened & { verdict: Verdict }>(
        "SELECT tenant_id, gallery_name, target_type, target_id, verdict FROM open_nfc_tap($1, $2, $3, $4)",
        [code, tap?.uid.toString("hex").toUpperCase() ?? null, tap?.counter ?? null, isBot],
      );
      return rows[0];
    });
    if (!row) throw new Problem(404, "story_not_found", "This code does not lead anywhere");
    // A published work shows itself; an unpublished one shows only the gallery (S-INV-08).
    const { work, links, gallery, page } = await this.db.tx({}, async (tx) => {
      const found = row.target_type === "artwork" ? (await tx.query("SELECT public_artwork(NULL, $1) AS w", [row.target_id])).rows[0]?.w : null;
      return {
        work: found,
        links: found && !found.gone ? await publicLinks(tx, null, row.target_id, true) : [],
        page: found ? (found.gone ? null : `/artwork/${found.slug}`) : await publicPage(tx, row),
        gallery: (await tx.query("SELECT slug, phone FROM listed_galleries WHERE tenant_id = $1", [row.tenant_id])).rows[0],
      };
    });
    const images: { key: string; role: string; alt: string | null }[] = work?.images ?? [];
    const key = images[0]?.key;
    return {
      ...(work && !work.gone && {
        artwork: {
          slug: work.slug,
          title: work.title,
          artist: work.artist.name,
          artist_slug: work.artist.slug,
          year_made: work.year_made,
          medium: work.medium,
          about: work.about,
          status: work.status,
          price: work.price,
          links,
          image: key && config.cloudinary ? imageUrl(config.cloudinary, key, "large") : null,
          process: images.slice(1).flatMap((i) => (i.role === "process" && config.cloudinary ? [{ url: imageUrl(config.cloudinary, i.key, "large"), alt: i.alt }] : [])),
        },
      }),
      code,
      gallery: { name: row.gallery_name, slug: gallery?.slug ?? null, phone: gallery?.phone ?? null },
      target: { type: row.target_type, id: row.target_id },
      page,
      channel: row.channel ?? null,
      placement: row.placement ?? null,
      ...("verdict" in row ? { tag: { verdict: row.verdict } } : {}),
    };
  }
}
