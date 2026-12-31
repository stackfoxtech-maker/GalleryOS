import { Injectable } from "@nestjs/common";
import { ownOnly, requirePermission, unlimited } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";
import { sealMatches, sha256 } from "../consignments/document.js";
import { checkContact } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { requireFlag } from "../system/flags.js";
import { picture } from "../presence/cards.js";
import type { Copy } from "../sales/availability.js";
import { KINDS, problemsFor, sharingSeal, warningsFor, writeQuick, type Kind, type PriceOptions, type SourceWork } from "./document.js";

export interface QuickInput extends PriceOptions {
  kind: Kind;
  title: string | null;
  /** The works, in order; or all works of a show. */
  works: string[];
  show_id: string | null;
  /** The copy a certificate is about, for one work only. */
  copy: Copy | null;
  /** With the story of the work and the artist's biography. */
  about: boolean;
  contact_id: string | null;
  /** Writes the recipient's name across every page. */
  mark: boolean;
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const WRITE = "catalogue.publication.write";
const LINK_DAYS = 30;
const EMAILS_A_DAY = 200;
// An art advisor has their own documents and those for people they advise.
const MINE = (param: string) => `(NOT ${param}::boolean OR p.created_by = app_user() OR c.advisor_id = app_user())`;

/** The stored text with addresses for its pictures, which are only signed when someone looks. */
function show(document: string) {
  const d = JSON.parse(document);
  return { ...d, works: d.works.map(({ picture: key, ...w }: { picture: string | null }) => ({ ...w, thumb: picture(key, "thumb"), large: picture(key, "large") })) };
}

/**
 * S-CAT-04 quick documents. A document is written from the records, shown, and stored exactly as it was shown.
 * shortcut: the reader's browser makes the PDF, as for invoices and agreements; render on a server with the Catalogue Studio (R2).
 */
@Injectable()
export class PublicationsService {
  constructor(private readonly db: Db) {}

  preview(actor: Actor, input: QuickInput) {
    return this.db.tx(actor, async (tx) => {
      const { document, warnings, problems } = await this.write(tx, input);
      return { document: show(document), sha256: sha256(document).toString("hex"), warnings, problems };
    });
  }

  /** `seen` is the fingerprint of what the person looked at: when a work has been sold or repriced since, they look again. */
  create(actor: Actor, input: QuickInput, seen: string, send: boolean) {
    return this.db.tx(actor, async (tx) => {
      const { document, problems, title } = await this.write(tx, input);
      if (problems.length) throw new Problem(422, "not_ready", "This document is not ready", problems.join(". "));
      const hash = sha256(document);
      if (hash.toString("hex") !== seen) throw new Problem(409, "changed", "Something changed since you looked", "Look at the document again: a work was sold or changed, or its price was");
      let to: string | null = null;
      if (send) {
        await requireFlag(tx, "shared_documents");
        if (!input.contact_id) throw new Problem(400, "invalid_request", "The request is not valid", "Choose who gets the link");
        to = (await tx.query("SELECT email FROM contacts WHERE id = $1", [input.contact_id])).rows[0].email;
        if (!to) throw new Problem(422, "no_email", "This contact has no email address", "Add one, or save the document as a PDF and send it yourself");
        await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('publication_mail' || app_tenant()::text, 0))");
        const { n } = (await tx.query("SELECT count(*)::int AS n FROM publications WHERE sent_to IS NOT NULL AND created_at > now() - interval '1 day'")).rows[0];
        if (n >= EMAILS_A_DAY) throw new Problem(429, "too_many", "That is a lot of emails for one day", "Try again tomorrow, or save the document as a PDF and send it yourself");
      }
      const id = uuidv7();
      await tx.query(
        `INSERT INTO publications (id, tenant_id, kind, title, contact_id, document, document_sha256, created_by, sent_to, link_until)
         VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, app_user(), $7, CASE WHEN $7::text IS NOT NULL THEN now() + make_interval(days => $8) END)`,
        [id, input.kind, title, input.contact_id, document, hash, to, LINK_DAYS],
      );
      if (to) await emit(tx, "publication.sent", id);
      await audit(tx, to ? "publication.send" : "publication.create", "publication", id, { kind: input.kind, contact_id: input.contact_id, prices: input.prices, trade_bps: input.prices === "trade" ? input.trade_bps : undefined, sha256: seen });
      return { id };
    });
  }

  /** shortcut: the newest 100; add pages with the publication library (S-CAT-01, R2). */
  list(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, WRITE);
      return (
        await tx.query(
          `SELECT p.id, p.kind, p.title, p.created_at, p.sent_to IS NOT NULL AS sent, p.withdrawn_at, coalesce(p.link_until < now(), false) AS lapsed, c.full_name AS contact, u.display_name AS by
             FROM publications p LEFT JOIN contacts c ON c.id = p.contact_id JOIN users u ON u.id = p.created_by WHERE ${MINE("$1")} ORDER BY p.id DESC LIMIT 100`,
          [await ownOnly(tx, WRITE)],
        )
      ).rows;
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, WRITE);
      const p = (
        await tx.query(
          `SELECT p.id, p.kind, p.title, p.document, p.contact_id, p.sent_to, p.link_until, p.withdrawn_at, p.created_at, coalesce(p.link_until < now(), false) AS lapsed, c.full_name AS contact, u.display_name AS by
             FROM publications p LEFT JOIN contacts c ON c.id = p.contact_id JOIN users u ON u.id = p.created_by WHERE p.id = $1 AND ${MINE("$2")}`,
          [id, await ownOnly(tx, WRITE)],
        )
      ).rows[0];
      if (!p) throw NOT_FOUND;
      return { ...p, document: show(p.document), link: p.sent_to ? sharingLink(id) : null };
    });
  }

  withdraw(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, WRITE);
      const { rowCount } = await tx.query(
        `UPDATE publications SET withdrawn_at = now() WHERE withdrawn_at IS NULL AND sent_to IS NOT NULL
            AND id = (SELECT p.id FROM publications p LEFT JOIN contacts c ON c.id = p.contact_id WHERE p.id = $1 AND ${MINE("$2")})`,
        [id, await ownOnly(tx, WRITE)],
      );
      if (!rowCount) throw NOT_FOUND;
      await audit(tx, "publication.withdraw", "publication", id);
      return { id };
    });
  }

  /** For the reader, who has no account: the link is the key. */
  open(id: string, seal: string) {
    if (!sealMatches(sharingSeal(config.fieldKey, id), seal)) throw NOT_FOUND;
    return this.db.tx({}, async (tx) => {
      const p = (await tx.query("SELECT * FROM shared_publication($1)", [id])).rows[0];
      if (!p) throw NOT_FOUND;
      return p.open ? { title: p.title, until: p.link_until, document: show(p.document) } : { gallery: JSON.parse(p.document).gallery.name, document: null };
    });
  }

  private async write(tx: Tx, input: QuickInput) {
    await requirePermission(tx, WRITE);
    if (input.prices !== "none") await requirePermission(tx, "inventory.price.read");
    const gallery = (
      await tx.query(
        `SELECT t.name, l.address, g.email, g.phone, coalesce(s.discount_limit_bps, 1000) AS discount_limit_bps, u.display_name AS by, (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today
           FROM tenants t JOIN users u ON u.id = app_user() LEFT JOIN gallery_profiles g ON g.tenant_id = t.id LEFT JOIN tax_settings s ON s.tenant_id = t.id
           LEFT JOIN LATERAL (SELECT address FROM locations WHERE kind = 'gallery' ORDER BY id LIMIT 1) l ON true WHERE t.id = app_tenant()`,
      )
    ).rows[0];
    let recipient: string | null = null;
    if (input.contact_id) {
      await requirePermission(tx, "crm.contact.read");
      await checkContact(tx, input.contact_id);
      recipient = (await tx.query("SELECT full_name FROM contacts WHERE id = $1", [input.contact_id])).rows[0].full_name;
    }
    if (input.prices === "trade") {
      if (!recipient) throw new Problem(400, "invalid_request", "The request is not valid", "A trade price is for one named person: choose who gets the document");
      // The same limit as for a discount on an invoice (§6.7).
      if (input.trade_bps > gallery.discount_limit_bps && !(await unlimited(tx, "sales.discount.approve"))) {
        throw new Problem(403, "over_limit", `Trade prices may be up to ${gallery.discount_limit_bps / 100}% lower`, "A director or the owner can go further");
      }
    }
    const exhibition = input.show_id ? (await tx.query("SELECT title, starts_on::text, ends_on::text, concat_ws(', ', venue_name, venue_address, venue_city) AS venue, curator FROM exhibitions WHERE id = $1", [input.show_id])).rows[0] : null;
    if (input.show_id && !exhibition) throw new Problem(400, "invalid_request", "The request is not valid", "show_id is not one of the gallery's shows");
    const works = await sourceWorks(tx, input);
    const title = input.title ?? (exhibition ? `${exhibition.title}: ${KINDS[input.kind].toLowerCase()}` : works.length === 1 && input.kind !== "price_list" ? `${KINDS[input.kind]}: ${works[0]!.title}` : KINDS[input.kind]).slice(0, 200);
    const document = writeQuick(
      {
        kind: input.kind,
        title,
        as_of: gallery.today,
        gallery: { name: gallery.name, address: gallery.address, email: gallery.email, phone: gallery.phone },
        by: gallery.by,
        recipient,
        mark: input.mark && recipient !== null,
        show: exhibition && { ...exhibition, venue: exhibition.venue || null },
      },
      works,
      input,
      input.about,
    );
    return { document, title, warnings: works.flatMap((w) => warningsFor(w, input.kind, input, recipient !== null)), problems: works.flatMap((w) => problemsFor(w, input.kind)) };
  }
}

/** The works of a document or of labels, in order. */
export async function sourceWorks(tx: Tx, input: Pick<QuickInput, "works" | "show_id" | "copy">): Promise<SourceWork[]> {
  await requirePermission(tx, "inventory.work.read");
  const wanted: { id: string; kind: string | null; copy_no: number | null }[] = input.show_id
    ? (await tx.query("SELECT e.artwork_id AS id, e.kind, e.copy_no FROM exhibition_works w JOIN editions e ON e.id = w.edition_id WHERE w.exhibition_id = $1 ORDER BY w.position, e.id", [input.show_id])).rows
    : input.works.map((id) => ({ id, kind: input.copy?.kind ?? null, copy_no: input.copy?.no ?? null }));
  if (!wanted.length) throw new Problem(400, "invalid_request", "The request is not valid", input.show_id ? "This show has no works yet" : "Choose at least one work");
  const { rows } = await tx.query<SourceWork>(
    `SELECT a.id, a.inventory_no, r.name AS artist, r.bio AS artist_bio, r.birth_year, a.title, a.year_made, a.medium, a.about, a.height_mm, a.width_mm, a.depth_mm, a.edition_size, a.status,
            a.retail_price_minor, a.currency, a.price_visibility, m.storage_key AS picture, m.credit,
            CASE WHEN x.kind IS NOT NULL AND (a.edition_size > 1 OR x.kind <> 'numbered') THEN edition_label(x.kind, x.copy_no, a.edition_size) END AS copy
       FROM unnest($1::uuid[], $2::text[], $3::int[]) WITH ORDINALITY x(id, kind, copy_no, n) JOIN artworks a ON a.id = x.id JOIN artists r ON r.id = a.artist_id
       LEFT JOIN LATERAL (SELECT storage_key, credit FROM media WHERE subject_type = 'artwork' AND subject_id = a.id AND kind = 'image' AND media_open(media) ORDER BY sort_order, id LIMIT 1) m ON true
      WHERE a.status NOT IN ('returned','archived') AND (x.kind IS DISTINCT FROM 'numbered' OR x.copy_no <= a.edition_size)
        AND (x.kind IS NULL OR x.kind = 'numbered' OR EXISTS (SELECT 1 FROM editions e WHERE e.artwork_id = a.id AND e.kind = x.kind AND e.copy_no = x.copy_no))
      ORDER BY x.n`,
    [wanted.map((w) => w.id), wanted.map((w) => w.kind), wanted.map((w) => w.copy_no)],
  );
  if (rows.length !== wanted.length) {
    const detail = input.copy ? "This work has no such copy" : "A work is no longer with the gallery. Choose the works again";
    throw new Problem(409, "work_gone", "Not every work can be used", detail);
  }
  return rows;
}

export const sharingLink = (id: string) => `${config.publicWebUrl}/d/${id}/${sharingSeal(config.fieldKey, id)}`;
