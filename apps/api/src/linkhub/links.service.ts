import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { mayChangeWork } from "../inventory/drafts.js";
import { Poller } from "../common/poller.js";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { fileUrl, imageUrl, uploadForm, verifyUpload } from "../inventory/cloudinary.js";
import { requireFlag } from "../system/flags.js";
import { checkAddress, player, readAddress, verdict } from "./providers.js";
import { BlockedAddress, statusOf } from "./safe-fetch.js";

export const ROLES = ["process", "voice", "talk", "installation", "social", "press", "model_3d", "literature", "market_record", "internal"] as const;
export const VISIBILITIES = ["public", "story", "private"] as const; // "recipient" comes with private presentations
export const RIGHTS = ["own", "artist_permitted", "third_party_link"] as const;
export const LANGUAGES = ["en", "hi"] as const;

/** What links are about, by its part of the address. Only works have a story page. */
export const ABOUT = {
  artworks: { type: "artwork", from: "artworks", name: "title", open: "s.published_at IS NOT NULL", draft: "s.status = 'draft'" },
  artists: { type: "artist", from: "artists", name: "name", open: "EXISTS (SELECT 1 FROM listed_artists l WHERE l.artist_id = s.id)", draft: "false" },
  exhibitions: { type: "show", from: "exhibitions", name: "title", open: "s.published_at IS NOT NULL", draft: "false" },
} as const;
export type About = keyof typeof ABOUT;

export interface LinkDetails {
  role: (typeof ROLES)[number];
  title: string;
  caption: string | null;
  language: (typeof LANGUAGES)[number] | null;
  transcript: string | null;
  captions: string | null | undefined; // undefined: keep what is stored
  cover_media_id: string | null;
  visibility: (typeof VISIBILITIES)[number];
  rights_basis: (typeof RIGHTS)[number];
}
export interface Upload {
  kind: "video" | "audio";
  public_id: string;
  version: string;
  signature: string;
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const MAX_LINKS = 50;

function cloudinary() {
  if (!config.cloudinary) throw new Problem(409, "uploads_unavailable", "Files cannot be uploaded yet", "Paste an address instead");
  return config.cloudinary;
}
const image = (key: string | null, size: "thumb" | "large") => (key && config.cloudinary ? imageUrl(config.cloudinary, key, size) : null);

interface Stored {
  provider: string;
  url: string | null;
  provider_ref: string | null;
  rights_basis: string;
  cover_key: string | null;
}
/** How a link is shown. Somebody else's content is linked to, not played here (§20.6 "third party (link only)"). */
function shown<T extends Stored>({ provider_ref, cover_key, rights_basis, ...link }: T) {
  const own = link.url === null;
  return {
    ...link,
    player: rights_basis === "third_party_link" ? null : player({ provider: link.provider, url: link.url, ref: provider_ref }),
    file: own && config.cloudinary ? fileUrl(config.cloudinary, provider_ref!, link.provider === "own_audio" ? "audio" : "video") : null,
    cover: image(cover_key, "large"),
  };
}

/** What visitors may see of a work: `story` is after scanning its label, otherwise its public page. */
export async function publicLinks(tx: Tx, slug: string | null, id: string | null, story: boolean) {
  return (await tx.query("SELECT * FROM public_links($1, $2, $3)", [slug, id, story])).rows.map(shown);
}

/** The same for an artist's or a show's page; an artist's name the gallery each comes from. */
export async function profileLinks(tx: Tx, type: "artist" | "show", slug: string) {
  const links = (await tx.query("SELECT * FROM public_profile_links($1, $2)", [type, slug])).rows.map(shown);
  // Two galleries may have added the same film.
  return links.filter((l, i) => !l.url || links.findIndex((o) => o.url === l.url) === i);
}

/** S-LNK-01: videos, posts, press and voice notes on a work, an artist or a show (§20). */
@Injectable()
export class LinksService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly poller = new Poller(new Logger(LinksService.name), () => this.checkAll(), 15 * 60_000);

  constructor(private readonly db: Db) {}

  onApplicationBootstrap() {
    this.poller.start();
  }
  onModuleDestroy() {
    return this.poller.stop();
  }

  list(actor: Actor, about: About, id: string) {
    const { type, from, name, open, draft } = ABOUT[about];
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const { rows } = await tx.query(`SELECT s.${name} AS title, ${open} AS public, ${draft} AS draft FROM ${from} s WHERE s.id = $1`, [id]);
      if (!rows[0]) throw NOT_FOUND;
      const links = await tx.query(
        `SELECT l.id, l.provider, l.url, l.provider_ref, l.role, l.title, l.caption, l.language, l.transcript, l.captions, l.cover_media_id, l.visibility, l.rights_basis,
                l.consent_withdrawn_at, l.health, l.fail_count, l.checked_at, u.display_name AS added_by, c.storage_key AS cover_key
           FROM media_links l LEFT JOIN users u ON u.id = l.added_by LEFT JOIN media c ON c.id = l.cover_media_id
          WHERE l.subject_type = $2 AND l.subject_id = $1 ORDER BY l.sort_order, link_rank(l.role, l.provider), l.id`,
        [id, type],
      );
      const images = await tx.query("SELECT id, alt_text, storage_key FROM media WHERE subject_type = $2 AND subject_id = $1 AND kind = 'image' ORDER BY sort_order, id", [id, type]);
      return {
        about: rows[0],
        links: links.rows.map((l) => ({ ...shown({ ...l, cover_key: l.cover_key ?? images.rows[0]?.storage_key ?? null }), rights_basis: l.rights_basis })),
        images: images.rows.map((m, i) => ({ id: m.id, name: m.alt_text ?? `Image ${i + 1}`, thumb: image(m.storage_key, "thumb") })),
        uploads: Boolean(config.cloudinary),
      };
    });
  }

  presign(actor: Actor, about: About, id: string) {
    const account = cloudinary();
    return this.db.tx(actor, async (tx) => {
      await this.editable(tx, about, id);
      await requireFlag(tx, "work_links");
      return uploadForm(account, `${actor.tenantId}/${id}/${uuidv7()}`, Date.now(), "video");
    });
  }

  /** The address is looked at first, outside the transaction: one that leads nowhere, or into a private network, is not kept. */
  async addAddress(actor: Actor, about: About, id: string, pasted: string, details: LinkDetails) {
    await this.db.tx(actor, (tx) => this.editable(tx, about, id));
    const address = readAddress(pasted);
    if (!address) throw new Problem(400, "invalid_address", "The request is not valid", "Paste a web address that starts with https://");
    const seen = await look(address.provider, address.url);
    if (seen === "blocked" || seen === "nowhere" || seen === "gone") {
      throw new Problem(422, "nothing_there", "There is nothing to see at this address", "Open it in a private window to check that everyone can, then paste it again");
    }
    return this.insert(actor, about, id, address, details);
  }

  addFile(actor: Actor, about: About, id: string, file: Upload, details: LinkDetails) {
    const account = cloudinary();
    if (!file.public_id.startsWith(`${actor.tenantId}/${id}/`) || !verifyUpload(account, file.public_id, file.version, file.signature)) {
      throw new Problem(400, "invalid_upload", "This upload could not be confirmed", "Upload the file again");
    }
    if (details.rights_basis === "third_party_link") throw new Problem(400, "invalid_request", "The request is not valid", "Only upload what is yours or what the artist permitted. Link to anything else");
    return this.insert(actor, about, id, { provider: `own_${file.kind}`, url: null, ref: file.public_id }, details);
  }

  private insert(actor: Actor, about: About, subject: string, at: { provider: string; url: string | null; ref: string | null }, d: LinkDetails) {
    const { type } = ABOUT[about];
    return this.db.tx(actor, async (tx) => {
      await this.editable(tx, about, subject);
      await requireFlag(tx, "work_links");
      await this.check(tx, type, subject, d);
      const { rows } = await tx.query<{ n: number; last: number }>("SELECT count(*)::int AS n, coalesce(max(sort_order), 0) AS last FROM media_links WHERE subject_type = $2 AND subject_id = $1", [subject, type]);
      if (rows[0]!.n >= MAX_LINKS) throw new Problem(409, "too_many", `There can be up to ${MAX_LINKS} links here`, "Remove one first");
      const id = uuidv7();
      const { rowCount } = await tx.query(
        `INSERT INTO media_links (id, tenant_id, subject_type, subject_id, provider, url, provider_ref, role, title, caption, language, transcript, captions, cover_media_id, visibility, rights_basis, sort_order, checked_at, added_by)
         VALUES ($1, app_tenant(), $16, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, now(), app_user()) ON CONFLICT DO NOTHING`,
        [id, subject, at.provider, at.url, at.ref, d.role, d.title, d.caption, d.language, d.transcript, at.provider === "own_video" ? (d.captions ?? null) : null, d.cover_media_id, d.visibility, d.rights_basis, rows[0]!.last && rows[0]!.last + 1, type],
      );
      if (!rowCount) throw new Problem(409, "already_there", "This is here already");
      await audit(tx, "link.create", "media_link", id, { [`${type}_id`]: subject, provider: at.provider, url: at.url, role: d.role, visibility: d.visibility, rights_basis: d.rights_basis });
      return { id };
    });
  }

  /** The address stays: another one is another link. */
  update(actor: Actor, id: string, d: LinkDetails) {
    return this.db.tx(actor, async (tx) => {
      const link = await this.own(tx, id);
      await this.check(tx, link.subject_type, link.subject_id, d);
      if (!link.url && d.rights_basis === "third_party_link") throw new Problem(400, "invalid_request", "The request is not valid", "A file kept here must be yours or permitted by the artist");
      await tx.query(
        "UPDATE media_links SET role = $2, title = $3, caption = $4, language = $5, transcript = $6, captions = CASE WHEN $11 THEN captions ELSE $7 END, cover_media_id = $8, visibility = $9, rights_basis = $10 WHERE id = $1",
        [id, d.role, d.title, d.caption, d.language, d.transcript, link.provider === "own_video" ? (d.captions ?? null) : null, d.cover_media_id, d.visibility, d.rights_basis, d.captions === undefined],
      );
      await audit(tx, "link.update", "media_link", id, { [`${link.subject_type}_id`]: link.subject_id, role: d.role, visibility: d.visibility, rights_basis: d.rights_basis, was: { visibility: link.visibility, rights_basis: link.rights_basis } });
      return { id };
    });
  }

  move(actor: Actor, id: string, up: boolean) {
    return this.db.tx(actor, async (tx) => {
      const link = await this.own(tx, id);
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('links' || $1::text, 0))", [link.subject_id]);
      const ids = (await tx.query<{ id: string }>("SELECT id FROM media_links WHERE subject_type = $2 AND subject_id = $1 ORDER BY sort_order, link_rank(role, provider), id", [link.subject_id, link.subject_type])).rows.map((r) => r.id);
      const at = ids.indexOf(id);
      const to = Math.min(ids.length - 1, Math.max(0, at + (up ? -1 : 1)));
      ids.splice(to, 0, ...ids.splice(at, 1));
      await tx.query("UPDATE media_links l SET sort_order = o.n FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, n) WHERE l.id = o.id", [ids]);
      return { id };
    });
  }

  /** §20.6: the artist takes the permission back. Pages ask the database each time, so it is gone from the next view on. */
  withdraw(actor: Actor, id: string, withdrawn: boolean) {
    return this.db.tx(actor, async (tx) => {
      const link = await this.own(tx, id);
      const { rowCount } = await tx.query("UPDATE media_links SET consent_withdrawn_at = CASE WHEN $2 THEN now() END WHERE id = $1 AND (consent_withdrawn_at IS NULL) = $2", [id, withdrawn]);
      if (rowCount) await audit(tx, withdrawn ? "link.withdraw" : "link.permit", "media_link", id, { [`${link.subject_type}_id`]: link.subject_id });
      return { id };
    });
  }

  remove(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const link = await this.own(tx, id);
      await tx.query("DELETE FROM media_links WHERE id = $1", [id]);
      await audit(tx, "link.delete", "media_link", id, { [`${link.subject_type}_id`]: link.subject_id, url: link.url, title: link.title });
      return { id };
    });
  }

  /** S-PUB-18 event media_played. */
  async played(code: string, link: string, isBot: boolean) {
    await this.db.tx({}, (tx) => tx.query("SELECT link_played($1, $2, $3)", [code, link, isBot]));
  }

  private async editable(tx: Tx, about: About, id: string): Promise<void> {
    await (about === "artworks" ? mayChangeWork(tx, "inventory.link.write", id) : requirePermission(tx, "inventory.link.write"));
    if (!(await tx.query(`SELECT 1 FROM ${ABOUT[about].from} WHERE id = $1`, [id])).rowCount) throw NOT_FOUND;
  }

  private async own(tx: Tx, id: string) {
    const link = (await tx.query<{ subject_type: (typeof ABOUT)[About]["type"]; subject_id: string; provider: string; url: string | null; title: string; visibility: string; rights_basis: string }>("SELECT subject_type, subject_id, provider, url, title, visibility, rights_basis FROM media_links WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (link?.subject_type === "artwork") await mayChangeWork(tx, "inventory.link.write", link.subject_id);
    else await requirePermission(tx, "inventory.link.write");
    if (!link) throw NOT_FOUND;
    return link;
  }

  private async check(tx: Tx, type: string, subject: string, { cover_media_id: cover, visibility }: LinkDetails): Promise<void> {
    if (visibility === "story" && type !== "artwork") throw new Problem(400, "invalid_request", "The request is not valid", "Only works have a story page");
    if (cover && !(await tx.query("SELECT 1 FROM media WHERE id = $1 AND subject_type = $3 AND subject_id = $2 AND kind = 'image'", [cover, subject, type])).rowCount) {
      throw new Problem(400, "invalid_request", "The request is not valid", "cover_media_id must be one of the pictures here");
    }
  }

  /** §20.7: the daily check, a few at a time. */
  private async checkAll(): Promise<void> {
    for (;;) {
      const due = (await this.db.tx({}, (tx) => tx.query<{ id: string; provider: string; url: string }>("SELECT * FROM links_to_check(10)"))).rows;
      if (!due.length || this.poller.stopped) return;
      const seen = await Promise.all(due.map((l) => look(l.provider, l.url)));
      // When nothing answers, it is this server that is cut off, not every page.
      if (due.length > 1 && seen.every((s) => s === "failed" || s === "nowhere")) return;
      for (const [i, l] of due.entries()) await this.db.tx({}, (tx) => tx.query("SELECT link_checked($1, $2)", [l.id, seen[i] === "ok" || seen[i] === "gone" ? seen[i] : "failed"]));
    }
  }
}

async function look(provider: string, url: string): Promise<"ok" | "gone" | "failed" | "nowhere" | "blocked"> {
  try {
    return verdict(provider, await statusOf(checkAddress(provider, url)));
  } catch (e) {
    if (e instanceof BlockedAddress) return "blocked";
    return (e as NodeJS.ErrnoException).code === "ENOTFOUND" ? "nowhere" : "failed";
  }
}
