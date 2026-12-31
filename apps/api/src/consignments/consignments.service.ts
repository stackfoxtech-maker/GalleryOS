import { Injectable } from "@nestjs/common";
import { beyondTeam, hasPermission, ownOnly, requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";
import { checkContact, VISIBLE } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { CLAUSES, fixedClauses, sealMatches, sha256, signingSeal, writeDocument, type AgreementWork, type Terms } from "./document.js";

export type Tab = "active" | "expiring" | "waiting" | "closed";
export const TABS = ["active", "expiring", "waiting", "closed"] as const;

export interface AgreementInput {
  party_name: string;
  party_email: string | null;
  party_address: string | null;
  starts_on: string;
  ends_on: string | null;
  artist_share_bps: number;
  terms: Terms;
  works: { artwork_id: string; agreed_price_minor: number | null; artist_share_bps: number | null }[];
  /** One more work, by its number. */
  add: string | null;
}

interface Row {
  id: string;
  amends_id: string | null;
  status: string;
  state: string;
  document: string;
  sha256: string;
  party_name: string;
  party_email: string | null;
  signed_at: Date | null;
  signed_name: string | null;
  signed_method: string | null;
  ended_at: Date | null;
}

const LINK_DAYS = 30;
const TODAY = "(now() AT TIME ZONE 'Asia/Kolkata')::date";
const NOT_FOUND = new Problem(404, "not_found", "Not found");
const HERE = "i.returned_on IS NULL AND a.status <> 'sold'";
/** What an agreement is today: its status, and for a signed one where it is in its term. */
export const STATE = `CASE WHEN c.status = 'signed' THEN CASE WHEN c.ends_on < ${TODAY} THEN 'expired' WHEN c.starts_on > ${TODAY} THEN 'upcoming' WHEN c.ends_on <= ${TODAY} + 60 THEN 'expiring' ELSE 'active' END
                    WHEN c.status = 'sent' AND c.sent_at < now() - interval '${LINK_DAYS} days' THEN 'lapsed' ELSE c.status END`;
const WHERE: Record<Tab, string> = {
  active: "s.state IN ('active','upcoming','expiring')",
  expiring: "s.state = 'expiring' OR (s.state IN ('expired','ended') AND w.here > 0)",
  waiting: "s.state IN ('draft','sent','declined','lapsed')",
  closed: "s.state IN ('expired','ended','replaced')",
};

const refusal = (e: { message?: string; detail?: string }): never => {
  if (e.message === "work_on_another_agreement") throw new Problem(409, "on_agreement", "A work is on another signed agreement for these days", e.detail);
  throw e;
};

/**
 * S-CSG-01 and 02: agreements with artists and private owners.
 * shortcut: signing is by a private emailed link (name typed, wording hashed) or on paper, with no e-sign provider;
 * plug one in once counsel confirms what Indian law needs. An edition is consigned whole, not copy by copy.
 */
@Injectable()
export class ConsignmentsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor, tab: Tab) {
    return this.db.tx(actor, async (tx) => {
      const money = await this.reads(tx);
      const { rows } = await tx.query(
        `SELECT c.id, c.reference, c.party_name, c.starts_on::text AS starts_on, c.ends_on::text AS ends_on, c.artist_share_bps, c.signed_at, s.state, w.works, w.here, w.value_minor
           FROM consignments c CROSS JOIN LATERAL (SELECT ${STATE} AS state) s
          CROSS JOIN LATERAL (SELECT count(*)::int AS works, count(*) FILTER (WHERE ${HERE} AND c.status <> 'replaced')::int AS here,
                                     coalesce(sum(coalesce(i.agreed_price_minor, a.retail_price_minor)) FILTER (WHERE ${HERE} AND c.status <> 'replaced'), 0)::bigint AS value_minor
                                FROM consignment_items i JOIN artworks a ON a.id = i.artwork_id WHERE i.consignment_id = c.id) w
          WHERE ${WHERE[tab]} ORDER BY c.ends_on NULLS LAST, c.id DESC LIMIT 200`,
      );
      return { consignments: money ? rows : rows.map(({ artist_share_bps: _, value_minor: __, ...r }) => r) };
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      if (!(await this.reads(tx))) throw new Problem(403, "forbidden", "You do not have access to this", "Your role sees agreements in the list only");
      const { rows } = await tx.query(
        `SELECT c.*, c.starts_on::text AS starts_on, c.ends_on::text AS ends_on, encode(c.document_sha256, 'hex') AS document_sha256, s.state, u.display_name AS sent_by,
                o.reference AS amends, n.id AS next_id, n.reference AS next
           FROM consignments c CROSS JOIN LATERAL (SELECT ${STATE} AS state) s LEFT JOIN users u ON u.id = c.sent_by LEFT JOIN consignments o ON o.id = c.amends_id
           LEFT JOIN LATERAL (SELECT id, reference FROM consignments x WHERE x.amends_id = c.id ORDER BY x.id DESC LIMIT 1) n ON true WHERE c.id = $1`,
        [id],
      );
      const c = rows[0];
      if (!c) throw NOT_FOUND;
      const works = (
        await tx.query(
          `SELECT a.id AS artwork_id, a.inventory_no, a.title, a.status, r.name AS artist, a.retail_price_minor, i.agreed_price_minor, i.artist_share_bps, i.returned_on::text AS returned_on
             FROM consignment_items i JOIN artworks a ON a.id = i.artwork_id JOIN artists r ON r.id = a.artist_id WHERE i.consignment_id = $1 ORDER BY a.inventory_no`,
          [id],
        )
      ).rows;
      const { document, tenant_id: _, ...rest } = c;
      if (c.status !== "draft") return { ...rest, works, document: JSON.parse(document) };
      // The artist's other works that could go on it.
      const others = c.artist_id
        ? (
            await tx.query(
              `SELECT a.id AS artwork_id, a.inventory_no, a.title, a.status, a.retail_price_minor FROM artworks a
                WHERE a.artist_id = $1 AND a.status NOT IN ('sold','archived','returned') AND active_agreement(a.id) IS NULL
                  AND NOT EXISTS (SELECT 1 FROM consignment_items i WHERE i.consignment_id = $2 AND i.artwork_id = a.id) ORDER BY a.inventory_no LIMIT 200`,
              [c.artist_id, id],
            )
          ).rows
        : [];
      return { ...rest, works, others, document: null, fixed_clauses: fixedClauses(c), problems: this.problems(c, works.length) };
    });
  }

  /** A draft with an artist or a private owner, on the terms of the gallery's last agreement. */
  create(actor: Actor, party: { artist_id: string } | { contact_id: string }) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "consignment.agreement.write");
      const last = (await tx.query("SELECT artist_share_bps, terms FROM consignments ORDER BY id DESC LIMIT 1")).rows[0];
      const terms: Terms = last?.terms ?? { discount: "shared", return_days: 7, pay_days: 30, clauses: CLAUSES };
      let who: { name: string; email: string | null; share?: number | null } | undefined;
      if ("contact_id" in party) {
        await checkContact(tx, party.contact_id);
        who = (await tx.query("SELECT full_name AS name, email FROM contacts WHERE id = $1", [party.contact_id])).rows[0];
      } else {
        who = (
          await tx.query(
            `SELECT CASE WHEN r.estate THEN coalesce(c.full_name, r.name) ELSE r.name END AS name, c.email, r.artist_share_bps AS share
               FROM artists r LEFT JOIN contacts o ON o.id = r.contact_id LEFT JOIN contacts c ON c.id = coalesce(o.merged_into, o.id) AND c.erasure_requested_at IS NULL AND $2 AND ${VISIBLE("$3")} WHERE r.id = $1`,
            [party.artist_id, await hasPermission(tx, "crm.contact.read"), await ownOnly(tx, "crm.contact.read")],
          )
        ).rows[0];
        if (!who) throw NOT_FOUND;
        // Email and address as they were on the last agreement with this artist.
        const before = (await tx.query("SELECT party_name, party_email, party_address FROM consignments WHERE artist_id = $1 ORDER BY id DESC LIMIT 1", [party.artist_id])).rows[0];
        if (before) return this.insert(tx, { ...before, starts_on: null, ends_on: null, artist_share_bps: who.share ?? last.artist_share_bps, terms, artist_id: party.artist_id, contact_id: null, amends_id: null });
      }
      return this.insert(tx, {
        party_name: who!.name, party_email: who!.email, party_address: null, starts_on: null, ends_on: null, artist_share_bps: who!.share ?? last?.artist_share_bps ?? 5000, terms,
        artist_id: "artist_id" in party ? party.artist_id : null, contact_id: "contact_id" in party ? party.contact_id : null, amends_id: null,
      });
    });
  }

  update(actor: Actor, id: string, input: AgreementInput) {
    return this.db.tx(actor, async (tx) => {
      const c = await this.draft(tx, id);
      if (input.ends_on && input.ends_on < input.starts_on) throw new Problem(400, "invalid_request", "The request is not valid", "The agreement ends before it starts");
      await tx.query(
        `UPDATE consignments SET party_name = $2, party_email = $3, party_address = $4, starts_on = $5, ends_on = $6, artist_share_bps = $7, terms = $8 WHERE id = $1`,
        [id, input.party_name, input.party_email, input.party_address, input.starts_on, input.ends_on, input.artist_share_bps, JSON.stringify(input.terms)],
      );
      const works = [...input.works];
      if (input.add) {
        const found = (await tx.query<{ id: string }>("SELECT id FROM artworks WHERE upper(inventory_no) = upper($1)", [input.add])).rows[0];
        if (!found) throw new Problem(400, "invalid_request", "The request is not valid", `There is no work with number ${input.add}`);
        if (!works.some((w) => w.artwork_id === found.id)) works.push({ artwork_id: found.id, agreed_price_minor: null, artist_share_bps: null });
      }
      await tx.query("DELETE FROM consignment_items WHERE consignment_id = $1", [id]);
      const { rowCount } = await tx.query(
        `INSERT INTO consignment_items (tenant_id, consignment_id, artwork_id, agreed_price_minor, artist_share_bps)
         SELECT app_tenant(), $1, a.id, coalesce(x.agreed_price_minor, a.retail_price_minor), nullif(x.artist_share_bps, $3)
           FROM jsonb_to_recordset($2::jsonb) AS x(artwork_id uuid, agreed_price_minor bigint, artist_share_bps int) JOIN artworks a ON a.id = x.artwork_id
          WHERE a.status NOT IN ('sold','archived') AND ($4::uuid IS NULL OR a.artist_id = $4)`,
        [id, JSON.stringify(works), input.artist_share_bps, c.artist_id],
      );
      if (rowCount !== works.length) throw new Problem(400, "invalid_request", "The request is not valid", c.artist_id ? `Only unsold works by ${c.party_name} can be on this agreement` : "Only unsold works can be on an agreement");
      await audit(tx, "consignment.update", "consignment", id, { ...input, works: works.length });
      return { id };
    });
  }

  /** Freezes the wording and emails the other side their link. Without an email address it is printed and signed on paper. */
  send(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const c = await this.draft(tx, id);
      const works = (
        await tx.query<AgreementWork>(
          `SELECT a.inventory_no, r.name AS artist, a.title, a.year_made, a.medium, a.height_mm, a.width_mm, a.depth_mm, a.edition_size, i.agreed_price_minor, i.artist_share_bps
             FROM consignment_items i JOIN artworks a ON a.id = i.artwork_id JOIN artists r ON r.id = a.artist_id WHERE i.consignment_id = $1 ORDER BY a.inventory_no`,
          [id],
        )
      ).rows;
      const missing = this.problems(c, works.length);
      if (missing.length) throw new Problem(422, "not_ready", "This agreement is not ready", missing.join(". "));
      // An agreement that takes over from a running one may not leave days between them.
      const gap = await tx.query(`SELECT 1 FROM consignments WHERE id = $1 AND status = 'signed' AND $2::date > ${TODAY} AND (ends_on IS NULL OR ends_on >= $2::date)`, [c.amends_id, c.starts_on]);
      if (gap.rowCount) throw new Problem(422, "not_ready", "This agreement is not ready", "It replaces an agreement that still runs: let it start today, or the day after the other one ends");
      const gallery = (
        await tx.query(
          `SELECT coalesce(t.legal_name, t.name) AS name, l.address, l.gstin FROM tenants t
             LEFT JOIN LATERAL (SELECT address, gstin FROM locations WHERE kind = 'gallery' ORDER BY id LIMIT 1) l ON true WHERE t.id = app_tenant()`,
        )
      ).rows[0];
      const me = (await tx.query("SELECT display_name FROM users WHERE id = app_user()")).rows[0].display_name;
      const document = writeDocument(c as never, gallery, me, works);
      const hash = sha256(document);
      await tx.query("UPDATE consignments SET document = $2, document_sha256 = $3, sent_by = app_user(), sent_at = now(), decline_reason = NULL, status = 'sent' WHERE id = $1", [id, document, hash]);
      await audit(tx, "consignment.send", "consignment", id, { sha256: hash.toString("hex") });
      await emit(tx, "consignment.sent", id);
      return { id };
    });
  }

  signedOnPaper(actor: Actor, id: string, name: string, day: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "consignment.agreement.write");
      const c = await this.find(tx, id);
      if (c.status !== "sent") throw new Problem(409, "not_waiting", "This agreement is not waiting for a signature");
      await this.markSigned(tx, c, name, "paper", day);
      await audit(tx, "consignment.sign", "consignment", id, { name, on_paper: true, day, sha256: c.document_sha256.toString("hex") });
      return { id };
    });
  }

  /** To change something: the wording that was sent stops counting, and so does its link. */
  takeBack(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "consignment.agreement.write");
      const { rowCount } = await tx.query(
        `UPDATE consignments SET status = 'draft', version = version + 1, document = NULL, document_sha256 = NULL, sent_by = NULL, sent_at = NULL WHERE id = $1 AND status IN ('sent','declined')`,
        [id],
      );
      if (!rowCount) throw new Problem(409, "not_waiting", "This agreement is not waiting for a signature");
      await audit(tx, "consignment.take_back", "consignment", id);
      return { id };
    });
  }

  discard(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const c = await this.draft(tx, id);
      await tx.query("DELETE FROM consignment_items WHERE consignment_id = $1", [id]);
      await tx.query("DELETE FROM consignments WHERE id = $1", [id]);
      await audit(tx, "consignment.discard", "consignment", id, { reference: c.reference, party_name: c.party_name });
      return { id };
    });
  }

  /** A signed agreement is never edited: a change or a renewal is a new draft that takes over when it is signed. */
  amend(actor: Actor, id: string, renew: boolean) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "consignment.agreement.write");
      const c = await this.find(tx, id);
      if (c.status !== "signed") throw new Problem(409, "not_signed", "Only a signed agreement can be renewed or changed");
      const open = (await tx.query("SELECT id FROM consignments WHERE amends_id = $1 AND status IN ('draft','sent','declined')", [id])).rows[0];
      if (open) return { id: open.id as string };
      // A renewal starts the day after the end; an addendum, or a renewal of one that has ended or has no end, starts today.
      const { rows } = await tx.query(`SELECT CASE WHEN $2 AND ends_on >= ${TODAY} THEN ends_on + 1 ELSE ${TODAY} END::text AS starts_on, CASE WHEN NOT $2 AND ends_on >= ${TODAY} THEN ends_on END::text AS ends_on FROM consignments WHERE id = $1`, [id, renew]);
      const made = await this.insert(tx, { ...c, ...rows[0], amends_id: id });
      await tx.query(
        `INSERT INTO consignment_items (tenant_id, consignment_id, artwork_id, agreed_price_minor, artist_share_bps)
         SELECT i.tenant_id, $2, i.artwork_id, i.agreed_price_minor, i.artist_share_bps FROM consignment_items i JOIN artworks a ON a.id = i.artwork_id WHERE i.consignment_id = $1 AND ${HERE} AND a.status <> 'archived'`,
        [id, made.id],
      );
      return made;
    });
  }

  end(actor: Actor, id: string, reason: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "consignment.agreement.end");
      const c = await this.find(tx, id);
      if (c.status !== "signed") throw new Problem(409, "not_signed", "Only a signed agreement can be ended");
      await tx.query("UPDATE consignments SET status = 'ended', ended_at = now(), ended_reason = $2 WHERE id = $1", [id, reason]);
      await audit(tx, "consignment.end", "consignment", id, { reason });
      return { id };
    });
  }

  // --- the other side, by their link ---------------------------------------------------------------------------

  open(id: string, seal: string) {
    return this.byLink(id, seal, async (_, c) => ({
      state: c.state, document: JSON.parse(c.document), sha256: c.sha256, party_name: c.party_name, signed_at: c.signed_at, signed_name: c.signed_name, signed_method: c.signed_method, ended_at: c.ended_at,
    }));
  }

  sign(id: string, seal: string, name: string, hash: string, device: string) {
    return this.byLink(id, seal, async (tx, c) => {
      if (c.status === "signed") return { signed: true };
      this.stillOpen(c);
      if (hash !== c.sha256) throw new Problem(409, "changed", "The agreement has changed", "Read it again, then sign");
      await this.markSigned(tx, c, name, "link", null);
      const seen = (await tx.query("SELECT device_name($1) AS d", [device])).rows[0].d;
      await audit(tx, "consignment.sign", "consignment", id, { name, email: c.party_email, sha256: c.sha256, device: seen });
      await emit(tx, "consignment.signed", id);
      await emit(tx, "consignment.copy", id);
      return { signed: true };
    });
  }

  decline(id: string, seal: string, reason: string) {
    return this.byLink(id, seal, async (tx, c) => {
      this.stillOpen(c);
      await tx.query("UPDATE consignments SET status = 'declined', decline_reason = $2 WHERE id = $1", [id, reason]);
      await audit(tx, "consignment.decline", "consignment", id, { reason });
      await emit(tx, "consignment.declined", id);
      return { declined: true };
    });
  }

  private stillOpen(c: { state: string }) {
    if (c.state !== "sent") throw new Problem(409, "closed", "This agreement can no longer be signed here", c.state === "lapsed" ? "The link has expired. Ask the gallery to send it again" : "Ask the gallery about it");
  }

  /** The link is the key: its seal is checked before anything is read. */
  private async byLink<T>(id: string, seal: string, fn: (tx: Tx, c: Row) => Promise<T>): Promise<T> {
    const tenantId = (await this.db.tx({}, (tx) => tx.query<{ t: string | null }>("SELECT agreement_gallery($1) AS t", [id]))).rows[0]?.t;
    if (!tenantId) throw NOT_FOUND;
    return this.db.tx({ tenantId }, async (tx) => {
      const c = (
        await tx.query(`SELECT c.*, encode(c.document_sha256, 'hex') AS sha256, s.state FROM consignments c CROSS JOIN LATERAL (SELECT ${STATE} AS state) s WHERE c.id = $1 FOR UPDATE OF c`, [id])
      ).rows[0];
      if (!c?.document || !sealMatches(signingSeal(config.fieldKey, id, c.version), seal)) throw NOT_FOUND;
      return fn(tx, c);
    });
  }

  // --- reminders ---------------------------------------------------------------------------------------------

  async remind(): Promise<void> {
    const due = await this.db.tx({}, async (tx) => (await tx.query<{ tenant_id: string; consignment_id: string; days: number }>("SELECT * FROM expiring_agreements()")).rows);
    for (const d of due) {
      await this.db.tx({ tenantId: d.tenant_id }, async (tx) => {
        const { rowCount } = await tx.query("UPDATE consignments SET reminded_days = $2 WHERE id = $1 AND status = 'signed' AND (reminded_days IS NULL OR reminded_days > $2)", [d.consignment_id, d.days]);
        if (rowCount) await emit(tx, "consignment.expiring", d.consignment_id);
      });
    }
  }

  // --- helpers -----------------------------------------------------------------------------------------------

  /** Whether the person sees shares and values (§6.6), or only that an agreement exists. */
  private async reads(tx: Tx): Promise<boolean> {
    await requirePermission(tx, "consignment.agreement.read");
    return beyondTeam(tx, "consignment.agreement.read");
  }

  private async find(tx: Tx, id: string) {
    const c = (await tx.query("SELECT *, starts_on::text AS starts_on, ends_on::text AS ends_on FROM consignments WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!c) throw NOT_FOUND;
    return c;
  }

  private async draft(tx: Tx, id: string) {
    await requirePermission(tx, "consignment.agreement.write");
    const c = await this.find(tx, id);
    if (c.status !== "draft") throw new Problem(409, "not_a_draft", "This agreement is no longer a draft", "Take it back to change it, or make an addendum once it is signed");
    return c;
  }

  private problems(c: { party_address: string | null }, works: number): string[] {
    return [!works && "Add at least one work", !c.party_address && "Add the other side's address"].filter((p): p is string => Boolean(p));
  }

  private async insert(tx: Tx, c: Record<string, unknown>) {
    const id = uuidv7();
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('consignment' || app_tenant()::text, 0))");
    const { rows } = await tx.query(
      `INSERT INTO consignments (id, tenant_id, reference, artist_id, contact_id, party_name, party_email, party_address, starts_on, ends_on, artist_share_bps, terms, amends_id, created_by)
       SELECT $1, app_tenant(), 'CSG-' || lpad((coalesce(max(substring(reference FROM '^CSG-([0-9]{1,9})$')::int), 0) + 1)::text, 4, '0'), $2, $3, $4, $5, $6, coalesce($7::date, ${TODAY}), $8, $9, $10, $11, app_user()
         FROM consignments RETURNING reference`,
      [id, c.artist_id, c.contact_id, c.party_name, c.party_email, c.party_address, c.starts_on, c.ends_on, c.artist_share_bps, JSON.stringify(c.terms), c.amends_id],
    );
    await audit(tx, "consignment.create", "consignment", id, { reference: rows[0].reference, party_name: c.party_name });
    return { id };
  }

  /** A signature: the agreement it changes gives way, and its works count as consigned. */
  private async markSigned(tx: Tx, { id, amends_id }: { id: string; amends_id: string | null }, name: string, method: "link" | "paper", day: string | null) {
    const old = await tx.query(
      `UPDATE consignments o SET status = 'replaced', ended_at = now() FROM consignments n
        WHERE n.id = $1 AND o.id = $2 AND o.status = 'signed' AND daterange(o.starts_on, o.ends_on, '[]') && daterange(n.starts_on, n.ends_on, '[]')`,
      [id, amends_id],
    );
    if (old.rowCount) await audit(tx, "consignment.replace", "consignment", amends_id!, { by: id });
    await tx
      .query("UPDATE consignments SET status = 'signed', signed_at = coalesce($4::date::timestamp AT TIME ZONE 'Asia/Kolkata', now()), signed_name = $2, signed_method = $3 WHERE id = $1", [id, name, method, day])
      .catch(refusal);
    await tx.query(
      `UPDATE artworks SET ownership = 'consigned', status = CASE WHEN status = 'returned' THEN 'available' ELSE status END, version = version + 1, updated_at = now()
        WHERE id IN (SELECT artwork_id FROM consignment_items WHERE consignment_id = $1) AND (ownership <> 'consigned' OR status = 'returned')`,
      [id],
    );
  }
}
