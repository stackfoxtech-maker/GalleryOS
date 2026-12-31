import { Injectable } from "@nestjs/common";
import { hasPermission, ownOnly, requirePermission, unlimited } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { open, seal } from "../common/secret-box.js";
import { config } from "../config.js";
import { checkContact, VISIBLE } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { nextNumber, post } from "../finance/ledger.js";
import { defaultHsn, describeWork } from "../inventory/describe.js";
import { financialYear, FOREIGN, gstValue, lineTax, STATES, taxMode, today, type TaxMode } from "../finance/tax.js";
import { copyRow, freeCopy, LIVE, syncAvailability, takenCopies, type Copy } from "./availability.js";

export const KINDS = ["quote", "proforma", "tax_invoice"] as const;
export const STATUSES = ["draft", "issued", "part_paid", "paid", "cancelled"] as const;

export interface LineInput {
  id: string | null; // null: a new line
  description: string;
  hsn: string | null;
  qty: number;
  unit_minor: number;
  discount_minor: number;
  /** Margin scheme: what the gallery paid. null: GST on the whole price; undefined: as it was. */
  purchase_minor?: number | null;
}

export interface InvoiceInput {
  location_id: string;
  supply_type: "domestic" | "export";
  buyer_name: string;
  buyer_address: string | null;
  buyer_gstin: string | null;
  place_of_supply: string | null;
  due_on: string | null;
  terms: string | null;
  schedule: Instalment[];
  lines: LineInput[];
}

/** FIN-007/010: a deposit, a milestone or the balance. */
export interface Instalment {
  label: string;
  due_on: string;
  amount_minor: number;
}

interface Invoice {
  id: string;
  contact_id: string;
  kind: string;
  status: string;
  supply_type: string;
  location_id: string;
  gstin: string | null;
  fy: string;
  number: string | null;
  buyer_name: string;
  buyer_address: string | null;
  buyer_gstin: string | null;
  buyer_tax_id_kind: "pan" | "declaration" | null;
  place_of_supply: string | null;
  total_minor: number;
  due_on: string | null;
  schedule: Instalment[];
  taxable_minor: number;
  cgst_minor: number;
  sgst_minor: number;
  igst_minor: number;
  version: number;
}

interface Line extends LineInput {
  id: string;
  purchase_minor: number | null;
  artwork_id: string | null;
  edition_id: string | null;
}

interface Settings {
  legal_name: string | null;
  currency: string;
  gst_unregistered: boolean;
  discount_limit_bps: number;
  margin_scheme: boolean;
  payment_terms_days: number;
  payment_details: string | null;
  lut_number: string | null;
  lut_fy: string | null;
}

interface NewInvoice {
  /** Where the person works now; without it, or when nothing is sold there, the first with a GSTIN. */
  locationId?: string | null;
  kind: (typeof KINDS)[number];
  contactId: string;
  artworkId: string | null;
  copy: Copy | null;
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const HEADER = `i.id, i.kind, i.status, i.supply_type, i.location_id, i.gstin, i.fy, i.number, i.supplier_name, i.supplier_address, i.buyer_name,
  i.buyer_address, i.buyer_gstin, i.buyer_tax_id_kind, i.place_of_supply, i.lut_number, i.currency, i.taxable_minor, i.cgst_minor, i.sgst_minor,
  i.igst_minor, i.tax_minor, i.total_minor, i.due_on::text, i.terms, i.schedule, i.payment_details, i.reference_id, i.issued_at, i.created_at, i.version`;
// An issued document keeps the contact it was made for; after a merge that record points to the one kept.
const FROM = `invoices i JOIN contacts o ON o.id = i.contact_id JOIN contacts c ON c.id = coalesce(o.merged_into, o.id)`;
const MAX_MINOR = 1e15;
const OVER_LIMIT = "A discount is over the gallery's limit";

/** A price below the work's own counts as a discount, and so does one that is written on the document. */
export const overLimit = (full: number, price: number, limitBps: number) => (full - price) * 10_000 > full * limitBps;
export async function discountLimit(tx: Tx): Promise<number> {
  return (await tx.query<{ bps: number }>("SELECT coalesce((SELECT discount_limit_bps FROM tax_settings WHERE tenant_id = app_tenant()), 1000) AS bps")).rows[0]!.bps;
}

export const placeName = (code: string | null) => (code === FOREIGN ? "Outside India" : code ? (STATES[code] ?? code) : null);

/**
 * S-SAL-02/03: quotes, proformas, tax invoices and credit notes.
 * A draft's tax is worked out afresh each time it is shown and when it is issued, so it always uses today's rate;
 * an issued document never changes again (the database refuses it).
 * shortcut: INR only, whole credit notes only, no e-invoice number.
 */
@Injectable()
export class InvoicesService {
  constructor(private readonly db: Db) {}

  list(actor: Actor, filter: { kind: string | null; status: string | null; overdue: [number, number] | null; before: string | null; artwork: string | null; q: string | null }) {
    return this.db.tx(actor, async (tx) => {
      const limited = await this.reader(tx);
      const { rows } = await tx.query(
        `SELECT i.id, i.kind, i.number, i.status, i.buyer_name, i.total_minor, i.currency, i.due_on::text, i.issued_at, i.created_at,
                (SELECT min(r.due_on)::text FROM receivable_parts r WHERE r.invoice_id = i.id AND r.due_on < $5::date) AS overdue_since,
                CASE WHEN i.kind = 'tax_invoice' THEN invoice_paid(i.id) END AS paid_minor
           FROM ${FROM} WHERE ${VISIBLE("$1")} AND ($2::text IS NULL OR i.kind = $2) AND ($3::text IS NULL OR i.status = $3) AND ($4::uuid IS NULL OR i.id < $4)
            AND ($6::int IS NULL OR EXISTS (SELECT 1 FROM receivable_parts r WHERE r.invoice_id = i.id AND greatest($5::date - r.due_on, 0) BETWEEN $6 AND $8))
            AND ($9::text IS NULL OR i.number ILIKE $9 OR i.buyer_name ILIKE $9 OR c.full_name ILIKE $9)
            AND ($7::uuid IS NULL OR EXISTS (SELECT 1 FROM invoice_lines l WHERE l.invoice_id = i.id AND l.artwork_id = $7))
          ORDER BY i.id DESC LIMIT 51`,
        [limited, filter.kind, filter.status, filter.before, today(), filter.overdue?.[0], filter.artwork, filter.overdue?.[1], filter.q && `%${filter.q.replace(/[\\%_]/g, "\\$&")}%`],
      );
      const page = rows.slice(0, 50);
      return { invoices: page, next: rows.length > 50 ? page.at(-1)!.id : null };
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const limited = await this.reader(tx);
      const { rows } = await tx.query(
        `SELECT ${HEADER}, c.id AS contact_id, c.full_name AS contact, r.number AS reference_number, n.id AS credit_note_id, n.number AS credit_note_number
           FROM ${FROM} LEFT JOIN invoices r ON r.id = i.reference_id LEFT JOIN invoices n ON n.reference_id = i.id AND n.kind = 'credit_note'
          WHERE i.id = $1 AND ${VISIBLE("$2")}`,
        [id, limited],
      );
      const invoice = rows[0];
      if (!invoice) throw NOT_FOUND;
      const flags = (await tx.query("SELECT code, status FROM compliance_flags WHERE invoice_id = $1", [id])).rows;
      if (invoice.status !== "draft") {
        const lines = (
          await tx.query(
            `SELECT id, artwork_id, description, hsn, qty, unit_minor, discount_minor, tax_rate_bps, taxable_minor, gst_value(taxable_minor, purchase_minor) AS gst_value_minor, cgst_minor, sgst_minor, igst_minor
               FROM invoice_lines WHERE invoice_id = $1 ORDER BY position`,
            [id],
          )
        ).rows;
        const payments = (
          await tx.query(
            `SELECT p.id, p.receipt_number, p.method, p.amount_minor, p.received_on::text, coalesce((SELECT sum(amount_minor) FROM refunds WHERE payment_id = p.id), 0)::bigint AS refunded_minor
               FROM payments p WHERE p.invoice_id = $1 AND p.status IN ('captured','refunded') ORDER BY p.received_on, p.id`,
            [id],
          )
        ).rows;
        const mail = (
          await tx.query(
            `SELECT c.email IS NOT NULL AND c.erasure_requested_at IS NULL AS can_email, coalesce((SELECT remind_buyers FROM tax_settings), false) AS reminds,
                    EXISTS (SELECT 1 FROM invoice_quiet WHERE invoice_id = $1) AS quiet,
                    (SELECT min(due_on)::text FROM receivable_parts WHERE invoice_id = $1 AND due_on < $2::date) AS overdue_since
               FROM contacts c WHERE c.id = $3`,
            [id, today(), invoice.contact_id],
          )
        ).rows[0];
        const notices = (await tx.query("SELECT n.id, n.kind, n.created_at, u.display_name AS by FROM invoice_notices n LEFT JOIN users u ON u.id = n.created_by WHERE n.invoice_id = $1 AND n.kind <> 'overdue' ORDER BY n.created_at DESC LIMIT 20", [id])).rows;
        return { ...invoice, lines, flags, payments, mail, notices, place: placeName(invoice.place_of_supply) };
      }
      const lines = await this.lines(tx, id);
      const now = await this.compute(tx, invoice, lines);
      const locations = (await tx.query("SELECT id, name, gstin, address FROM locations WHERE kind = 'gallery' ORDER BY name, id")).rows;
      const problems = await this.problems(tx, invoice, now);
      const seesCost = await hasPermission(tx, "inventory.cost.read");
      const paid = new Map((seesCost ? (await tx.query<{ id: string; cost: number }>("SELECT id, cost_price_minor AS cost FROM artworks WHERE id = ANY ($1::uuid[]) AND ownership = 'owned' AND currency = 'INR'", [lines.flatMap((l) => l.artwork_id ?? [])])).rows : []).map((w) => [w.id, w.cost]));
      return {
        ...invoice, ...now.totals, gstin: now.gstin, flags,
        // `margin`: this person may choose the scheme for the line; `cost_minor` is what the inventory says was paid.
        lines: now.lines.map(({ purchase_minor, ...l }) => ({
          ...l,
          ...(seesCost && { purchase_minor, margin: purchase_minor !== null || (now.settings.margin_scheme && l.qty === 1 && paid.has(l.artwork_id ?? "")), cost_minor: paid.get(l.artwork_id ?? "") ?? null }),
        })), states: STATES, locations,
        place: placeName(invoice.place_of_supply), rates: now.rates,
        buyer_pan: await this.buyerPan(tx, invoice, now.totals.total_minor),
        problems,
        discount_only: problems.length === 1 && problems[0]!.startsWith(OVER_LIMIT),
      };
    });
  }

  create(actor: Actor, input: NewInvoice) {
    return this.db.tx(actor, (tx) => this.createIn(tx, input));
  }

  /** `agreed` is the price that an accepted offer names for the work. */
  async createIn(tx: Tx, input: NewInvoice, agreed?: number) {
    await requirePermission(tx, "sales.invoice.draft");
    await checkContact(tx, input.contactId);
    const location = (await tx.query("SELECT id, gstin FROM locations WHERE kind = 'gallery' ORDER BY id IS DISTINCT FROM $1::uuid, gstin IS NULL, name, id LIMIT 1", [input.locationId ?? null])).rows[0];
    if (!location) throw new Problem(409, "no_location", "Add a gallery location first", "Invoices need the address they are issued from");
    const id = uuidv7();
    // The buyer's address and GSTIN come from their last document, so they are typed once.
    await tx.query(
      `INSERT INTO invoices (id, tenant_id, contact_id, kind, location_id, gstin, fy, buyer_name, buyer_address, buyer_gstin, place_of_supply, supply_type, created_by)
       SELECT $1, app_tenant(), c.id, $3, $4, $5, $6, coalesce(p.buyer_name, c.full_name), p.buyer_address, p.buyer_gstin,
              coalesce(p.place_of_supply, left($5, 2)), coalesce(p.supply_type, 'domestic'), app_user()
         FROM contacts c LEFT JOIN LATERAL (SELECT * FROM invoices x WHERE x.contact_id = c.id ORDER BY x.id DESC LIMIT 1) p ON true WHERE c.id = $2`,
      [id, input.contactId, input.kind, location.id, location.gstin, financialYear(today())],
    );
    if (input.artworkId) await this.addLine(tx, await this.lockDraft(tx, id), "id", input.artworkId, input.copy, agreed);
    await this.store(tx, id);
    await audit(tx, "invoice.create", "invoice", id, input);
    return { id };
  }

  addWork(actor: Actor, id: string, inventoryNo: string, copy: Copy | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.invoice.draft");
      await this.addLine(tx, await this.lockDraft(tx, id), "inventory_no", inventoryNo, copy);
      await this.store(tx, id);
      await audit(tx, "invoice.add_work", "invoice", id, { inventory_no: inventoryNo });
      return { id };
    });
  }

  /** Saves the whole draft: lines left out are removed, lines without an id are added. */
  update(actor: Actor, id: string, version: number, input: InvoiceInput) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.invoice.draft");
      const draft = await this.lockDraft(tx, id);
      if (draft.version !== version) throw new Problem(409, "stale_version", "Someone else changed this draft", "Reload to see their changes, then edit again");
      const location = (await tx.query("SELECT gstin FROM locations WHERE id = $1 AND kind = 'gallery'", [input.location_id])).rows[0];
      if (!location) throw new Problem(400, "invalid_request", "The request is not valid", "location_id is not one of this gallery's locations");
      const known = new Map((await this.lines(tx, id)).map((l) => [l.id, l]));
      if (input.lines.some((l) => l.id && !known.has(l.id))) throw new Problem(400, "invalid_request", "The request is not valid", "A line is not on this document");
      if (input.lines.some((l) => l.id && known.get(l.id)!.edition_id && l.qty !== 1)) {
        throw new Problem(400, "invalid_request", "The request is not valid", "Each copy of a work is its own line, with quantity 1");
      }
      // Whoever may not see what a work cost cannot change it here either.
      const seesCost = await hasPermission(tx, "inventory.cost.read");
      const paid = (l: LineInput) => (seesCost && l.purchase_minor !== undefined ? l.purchase_minor : (known.get(l.id ?? "")?.purchase_minor ?? null));
      if (input.lines.some((l) => paid(l) !== null && (l.qty !== 1 || !known.get(l.id ?? "")?.artwork_id))) {
        throw new Problem(400, "invalid_request", "The request is not valid", "Only a line for one work of the gallery can use the margin scheme");
      }
      await tx.query(
        `UPDATE invoices SET location_id = $2, gstin = $3, supply_type = $4, buyer_name = $5, buyer_address = $6, buyer_gstin = $7, place_of_supply = $8,
                due_on = $9, terms = $10, schedule = $11 WHERE id = $1`,
        [id, input.location_id, location.gstin, input.supply_type, input.buyer_name, input.buyer_address, input.buyer_gstin, input.place_of_supply, input.due_on, input.terms, JSON.stringify(input.schedule)],
      );
      await tx.query("DELETE FROM invoice_lines WHERE invoice_id = $1 AND NOT id = ANY ($2::uuid[])", [id, input.lines.flatMap((l) => l.id ?? [])]);
      for (const [position, l] of input.lines.entries()) {
        await tx.query(
          `INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, description, hsn, qty, unit_minor, discount_minor)
           VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (id) DO UPDATE SET position = EXCLUDED.position, description = EXCLUDED.description, hsn = EXCLUDED.hsn, qty = EXCLUDED.qty,
              unit_minor = EXCLUDED.unit_minor, discount_minor = EXCLUDED.discount_minor, purchase_minor = $9`, // a new line is never for a work
          [l.id ?? uuidv7(), id, position, l.description, l.hsn, l.qty, l.unit_minor, l.discount_minor, paid(l)],
        );
      }
      await this.store(tx, id);
      await audit(tx, "invoice.update", "invoice", id, input);
      return { id };
    });
  }

  /** MG-2: the buyer's PAN, kept encrypted on the contact, or that they gave the permitted declaration instead. */
  setBuyerTaxId(actor: Actor, id: string, pan: string | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.invoice.draft");
      const draft = await this.lockDraft(tx, id);
      if (pan) await tx.query("UPDATE contacts SET tax_id_enc = $2 WHERE id = $1", [draft.contact_id, seal(config.fieldKey, actor.tenantId!, pan)]);
      await tx.query("UPDATE invoices SET buyer_tax_id_kind = $2 WHERE id = $1", [id, pan ? null : "declaration"]);
      await audit(tx, "invoice.buyer_tax_id", "invoice", id, { kind: pan ? "pan" : "declaration" }); // never the PAN itself
      return { id };
    });
  }

  remove(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.invoice.draft");
      await this.lockDraft(tx, id);
      await tx.query("DELETE FROM invoice_lines WHERE invoice_id = $1", [id]);
      await tx.query("DELETE FROM invoices WHERE id = $1", [id]);
      await audit(tx, "invoice.delete", "invoice", id);
      return { id };
    });
  }

  /** A new draft with the same buyer and lines, e.g. to turn an accepted quote into an invoice. */
  duplicate(actor: Actor, id: string, kind: (typeof KINDS)[number]) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "sales.invoice.draft");
      const source = await this.visible(tx, id);
      const copy = uuidv7();
      await tx.query(
        `INSERT INTO invoices (id, tenant_id, contact_id, kind, supply_type, location_id, gstin, fy, buyer_name, buyer_address, buyer_gstin, place_of_supply, terms, created_by)
         SELECT $1, app_tenant(), coalesce(c.merged_into, c.id), $3, i.supply_type, i.location_id, l.gstin, $4, i.buyer_name, i.buyer_address, i.buyer_gstin,
                i.place_of_supply, i.terms, app_user()
           FROM invoices i JOIN contacts c ON c.id = i.contact_id JOIN locations l ON l.id = i.location_id WHERE i.id = $2`,
        [copy, source.id, kind, financialYear(today())],
      );
      const draft = await this.lockDraft(tx, copy);
      for (const l of await this.lines(tx, id)) {
        const named = (await tx.query<Copy>("SELECT kind, copy_no AS no FROM editions WHERE id = $1 AND (kind <> 'numbered' OR $2)", [l.edition_id, source.kind !== "tax_invoice"])).rows[0];
        await this.insertLine(tx, draft, l, l.artwork_id, named ?? null);
      }
      // A quote made from an agreed offer becomes the invoice for it, so its price needs no new approval.
      if (source.kind !== "tax_invoice") await tx.query("UPDATE offers SET invoice_id = $1 WHERE invoice_id = $2", [copy, id]);
      await this.store(tx, copy);
      await audit(tx, "invoice.create", "invoice", copy, { kind, from: id });
      return { id: copy };
    });
  }

  /**
   * Issues a draft: number, date, today's tax and copies of both parties, in one transaction. A tax invoice also
   * sells its works. `expected` is the total the person saw; if the tax has changed since, they look again first.
   * Asking twice gives the same answer, so a retry is safe.
   */
  issue(actor: Actor, id: string, expected: number) {
    return this.db.tx(actor, (tx) => this.issueIn(tx, actor, id, expected));
  }

  async issueIn(tx: Tx, actor: Actor, id: string, expected: number) {
    await requirePermission(tx, "sales.invoice.issue");
    const invoice = await this.lock(tx, id);
    if (invoice.status !== "draft") return { id, number: invoice.number, status: invoice.status };
    const lines = await this.lines(tx, id);
    const works = await this.lockWorks(tx, lines);
    const now = await this.compute(tx, invoice, lines);
    if (now.totals.total_minor !== expected) throw new Problem(409, "totals_changed", "The total has changed", "Reload, check the new total and issue it again");
    const problems = await this.problems(tx, invoice, now);
    if (problems.length) throw new Problem(422, "not_ready", "This document cannot be issued yet", problems.join(". "));

    const sale = invoice.kind === "tax_invoice";
    const pan = await this.buyerPan(tx, invoice, now.totals.total_minor);
    const number = await nextNumber(tx, now.gstin, now.fy, invoice.kind);
    await this.writeTotals(tx, invoice, now);
    if (sale) await tx.query("UPDATE invoice_lines SET consignment_id = active_agreement(artwork_id) WHERE invoice_id = $1 AND artwork_id IS NOT NULL", [id]); // for the payout
    await tx.query(
      `UPDATE invoices i SET status = 'issued', number = $2, issued_at = now(), supplier_name = $3, supplier_address = l.address, payment_details = $4,
              lut_number = $5, buyer_tax_id_kind = $6, buyer_tax_id_enc = $7, due_on = coalesce((i.schedule -> -1 ->> 'due_on')::date, i.due_on, $8::date + $9::int)
         FROM locations l WHERE i.id = $1 AND l.id = i.location_id`,
      [
        id, number, now.settings.legal_name, now.settings.payment_details, now.lut, pan.needed ? pan.kind : null,
        pan.needed && pan.value ? seal(config.fieldKey, actor.tenantId!, pan.value) : null, today(), now.settings.payment_terms_days,
      ],
    );
    if (sale) {
      const t = now.totals;
      await post(tx, "invoice", id, today(), { receivable: t.total_minor, sales: -t.taxable_minor, cgst: -t.cgst_minor, sgst: -t.sgst_minor, igst: -t.igst_minor });
      for (const l of lines.filter((x) => x.edition_id)) {
        await tx.query("UPDATE holds h SET released_at = now(), release_reason = 'sold' WHERE h.edition_id = $1 AND h.released_at IS NULL", [l.edition_id]);
      }
      for (const work of works) await syncAvailability(tx, work);
      // S-CSG-03 "converted to sale": what was out on approval, or here on consignment, is no longer awaited.
      await tx.query("UPDATE challan_items i SET awaited = false, invoice_id = $1 FROM invoice_lines l WHERE l.invoice_id = $1 AND l.edition_id = i.edition_id AND i.awaited", [id]);
    }
    await audit(tx, "invoice.issue", "invoice", id, { number, total_minor: now.totals.total_minor });
    return { id, number, status: "issued" };
  }

  /**
   * Cancels an issued invoice with a credit note for all of it, at the tax it was issued with, and puts its works
   * back on sale. The two documents both stay. Money already paid is then owed back to the buyer: see refunds.
   */
  credit(actor: Actor, id: string, reason: string) {
    return this.db.tx(actor, (tx) => this.creditIn(tx, id, reason));
  }

  async creditIn(tx: Tx, id: string, reason: string) {
    await requirePermission(tx, "sales.creditnote.issue");
    const invoice = await this.lock(tx, id);
    if (invoice.kind !== "tax_invoice" || !["issued", "part_paid", "paid"].includes(invoice.status)) {
      throw new Problem(409, "not_creditable", "This document cannot be credited", "Only an issued tax invoice can, once");
    }
    const works = await this.lockWorks(tx, await this.lines(tx, id));
    const note = uuidv7();
    const fy = financialYear(today());
    await tx.query(
      `INSERT INTO invoices (id, tenant_id, contact_id, kind, supply_type, location_id, gstin, fy, supplier_name, supplier_address, buyer_name, buyer_address,
              buyer_gstin, place_of_supply, lut_number, currency, taxable_minor, cgst_minor, sgst_minor, igst_minor, terms, reference_id, created_by)
       SELECT $1, tenant_id, contact_id, 'credit_note', supply_type, location_id, gstin, $3, supplier_name, supplier_address, buyer_name, buyer_address,
              buyer_gstin, place_of_supply, lut_number, currency, taxable_minor, cgst_minor, sgst_minor, igst_minor, $4, id, app_user() FROM invoices WHERE id = $2`,
      [note, id, fy, reason],
    );
    await tx.query(
      `INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, artwork_id, edition_id, description, hsn, qty, unit_minor, discount_minor, purchase_minor, tax_rate_bps,
              cgst_minor, sgst_minor, igst_minor)
       SELECT gen_random_uuid(), tenant_id, $1, position, artwork_id, edition_id, description, hsn, qty, unit_minor, discount_minor, purchase_minor, tax_rate_bps,
              cgst_minor, sgst_minor, igst_minor FROM invoice_lines WHERE invoice_id = $2`,
      [note, id],
    );
    const number = await nextNumber(tx, invoice.gstin, fy, "credit_note");
    await tx.query("UPDATE invoices SET status = 'issued', number = $2, issued_at = now() WHERE id = $1", [note, number]);
    await post(tx, "invoice", note, today(), {
      receivable: -invoice.total_minor, sales: invoice.taxable_minor, cgst: invoice.cgst_minor, sgst: invoice.sgst_minor, igst: invoice.igst_minor,
    });
    await tx.query("UPDATE invoice_lines SET open_sale = false WHERE invoice_id = $1", [id]);
    await tx.query("UPDATE invoices SET status = 'cancelled' WHERE id = $1", [id]);
    await tx.query("UPDATE challan_items SET awaited = true, invoice_id = NULL WHERE invoice_id = $1", [id]);
    await tx.query("UPDATE artworks SET status = 'available', version = version + 1, updated_at = now() WHERE id = ANY ($1::uuid[]) AND status = 'sold'", [works]);
    for (const work of works) await syncAvailability(tx, work);
    await audit(tx, "invoice.credit", "invoice", id, { credit_note: number, reason });
    return { id: note, number };
  }

  // --- access and locking ------------------------------------------------------------------------------

  /** S-SAL-02 roles: whoever drafts, and accountants. True when only documents for one's own contacts may be seen. */
  async reader(tx: Tx): Promise<boolean> {
    if (!(await hasPermission(tx, "sales.invoice.draft"))) await requirePermission(tx, "finance.report.read");
    return ownOnly(tx, "finance.report.read");
  }

  async visible(tx: Tx, id: string, lock = false): Promise<Invoice> {
    const { rows } = await tx.query<Invoice>(
      `SELECT ${HEADER}, i.contact_id FROM ${FROM} WHERE i.id = $1 AND ${VISIBLE("$2")} ${lock ? "FOR UPDATE OF i" : ""}`,
      [id, await this.reader(tx)],
    );
    if (!rows[0]) throw NOT_FOUND;
    return rows[0];
  }

  private lock(tx: Tx, id: string) {
    return this.visible(tx, id, true);
  }

  private async lockDraft(tx: Tx, id: string): Promise<Invoice> {
    const invoice = await this.lock(tx, id);
    if (invoice.status !== "draft") throw new Problem(409, "issued", "This document is issued", "It can no longer be changed");
    return invoice;
  }

  private async lines(tx: Tx, id: string): Promise<Line[]> {
    return (await tx.query<Line>("SELECT id, artwork_id, edition_id, description, hsn, qty, unit_minor, discount_minor, purchase_minor FROM invoice_lines WHERE invoice_id = $1 ORDER BY position", [id])).rows;
  }

  /** In one order for everybody, so two sales of the same works cannot block each other. */
  private async lockWorks(tx: Tx, lines: Line[]): Promise<string[]> {
    const ids = [...new Set(lines.flatMap((l) => l.artwork_id ?? []))].sort();
    for (const id of ids) await tx.query("SELECT 1 FROM artworks WHERE id = $1 FOR UPDATE", [id]);
    return ids;
  }

  // --- lines ---------------------------------------------------------------------------------------------

  private async addLine(tx: Tx, invoice: Invoice, by: "id" | "inventory_no", value: string, copy: Copy | null, agreed?: number) {
    const canPrice = await hasPermission(tx, "inventory.price.read");
    const work = (
      await tx.query(
        `SELECT a.id, a.title, a.year_made, a.medium, a.height_mm, a.width_mm, a.depth_mm, a.category, coalesce(e.price_minor, a.retail_price_minor) AS retail_price_minor, a.currency, r.name AS artist,
                CASE WHEN $2::text IS NOT NULL THEN edition_label($2, $3, a.edition_size) END AS copy
           FROM artworks a JOIN artists r ON r.id = a.artist_id LEFT JOIN editions e ON e.artwork_id = a.id AND e.kind = $2 AND e.copy_no = $3 WHERE a.${by} = $1`,
        [value, copy?.kind ?? null, copy?.no ?? null],
      )
    ).rows[0];
    if (!work) throw new Problem(404, "not_found", "No work with that number");
    const listed = canPrice && work.currency === "INR" ? (work.retail_price_minor ?? 0) : 0;
    const unit = Math.max(listed, agreed ?? 0);
    await this.insertLine(
      tx,
      invoice,
      {
        description: describeWork(work, work.copy && `copy ${work.copy}`),
        hsn: defaultHsn(work.category),
        qty: 1,
        unit_minor: unit,
        discount_minor: agreed === undefined ? 0 : unit - agreed,
      },
      work.id,
      copy,
    );
  }

  private async insertLine(tx: Tx, invoice: Invoice, line: Omit<LineInput, "id">, artworkId: string | null, copy: Copy | null = null) {
    // A quote names a copy only when one was asked for, and does not take it.
    const edition = !artworkId ? null : invoice.kind === "tax_invoice" ? await this.takeCopy(tx, artworkId, invoice.contact_id, copy) : copy && (await copyRow(tx, artworkId, copy));
    await tx.query(
      `INSERT INTO invoice_lines (id, tenant_id, invoice_id, position, artwork_id, edition_id, open_sale, description, hsn, qty, unit_minor, discount_minor, purchase_minor)
       SELECT $1, app_tenant(), $2, coalesce(max(position) + 1, 0), $3, $4::uuid, $4::uuid IS NOT NULL AND $10, $5, $6, $7, $8, $9, $11::bigint FROM invoice_lines WHERE invoice_id = $2`,
      [uuidv7(), invoice.id, artworkId, edition, line.description, line.hsn, line.qty, line.unit_minor, line.discount_minor, invoice.kind === "tax_invoice", line.purchase_minor ?? null],
    );
  }

  /** The copy a tax invoice sells: the one asked for, or the one held for this buyer, or else the first that is free. */
  private async takeCopy(tx: Tx, artworkId: string, contactId: string, wanted: Copy | null): Promise<string> {
    const work = (await tx.query<{ edition_size: number }>("SELECT edition_size FROM artworks WHERE id = $1 FOR UPDATE", [artworkId])).rows[0]!;
    const taken = await takenCopies(tx, artworkId, contactId);
    const usable = (t: (typeof taken)[number]) => t.mine && !t.invoiced && !t.retired;
    const found = wanted ? taken.find((t) => t.kind === wanted.kind && t.no === wanted.no) : undefined;
    const copy = wanted ? (!found || usable(found) ? wanted : null) : (taken.find(usable) ?? freeCopy(taken, work.edition_size));
    if (!copy) {
      const invoiced = found?.invoiced ?? taken.find((t) => t.invoiced)?.invoiced;
      const why = found?.retired ? "That copy is retired" : invoiced ? `It is on ${invoiced}` : "It is on hold for someone else";
      throw new Problem(409, "edition_unavailable", wanted ? "This copy is taken" : "This work is taken", why);
    }
    return copyRow(tx, artworkId, copy);
  }

  // --- tax and checks ------------------------------------------------------------------------------------

  private async compute(tx: Tx, invoice: Invoice, lines: Line[]) {
    const day = today();
    const fy = financialYear(day);
    const settings = (
      await tx.query<Settings>(
        `SELECT t.legal_name, t.currency, coalesce(s.gst_unregistered, false) AS gst_unregistered, coalesce(s.discount_limit_bps, 1000) AS discount_limit_bps, coalesce(s.margin_scheme, false) AS margin_scheme,
                coalesce(s.payment_terms_days, 7) AS payment_terms_days, s.payment_details, s.lut_number, s.lut_fy
           FROM tenants t LEFT JOIN tax_settings s ON s.tenant_id = t.id WHERE t.id = app_tenant()`,
      )
    ).rows[0]!;
    const location = (await tx.query<{ gstin: string | null; address: string | null }>("SELECT gstin, address FROM locations WHERE id = $1", [invoice.location_id])).rows[0]!;
    const rates = (
      await tx.query<{ hsn: string; description: string; rate_bps: number }>(
        `SELECT DISTINCT ON (hsn) hsn, description, rate_bps FROM tax_rates WHERE tenant_id = app_tenant() AND effective_from <= $1 ORDER BY hsn, effective_from DESC`,
        [day],
      )
    ).rows;
    const byHsn = new Map(rates.map((r) => [r.hsn, r.rate_bps]));
    const exported = invoice.supply_type === "export";
    const lut = exported && location.gstin && settings.lut_fy === fy ? settings.lut_number : null;
    const mode: TaxMode = taxMode({ gstin: location.gstin, placeOfSupply: invoice.place_of_supply, export: exported, lut: Boolean(lut) });
    const taxed = lines.map((l) => {
      const rate = location.gstin ? (l.hsn && byHsn.has(l.hsn) ? byHsn.get(l.hsn)! : null) : 0;
      const taxable = l.qty * l.unit_minor - l.discount_minor;
      const value = gstValue(taxable, l.purchase_minor);
      const tax = lineTax(value, rate ?? 0, mode);
      return { ...l, tax_rate_bps: rate, taxable_minor: taxable, gst_value_minor: value, cgst_minor: tax.cgst, sgst_minor: tax.sgst, igst_minor: tax.igst };
    });
    const sum = (key: "taxable_minor" | "cgst_minor" | "sgst_minor" | "igst_minor") => taxed.reduce((n, l) => n + l[key], 0);
    const totals = { taxable_minor: sum("taxable_minor"), cgst_minor: sum("cgst_minor"), sgst_minor: sum("sgst_minor"), igst_minor: sum("igst_minor"), tax_minor: 0, total_minor: 0 };
    totals.tax_minor = totals.cgst_minor + totals.sgst_minor + totals.igst_minor;
    totals.total_minor = totals.taxable_minor + totals.tax_minor;
    if (totals.total_minor > MAX_MINOR) throw new Problem(400, "invalid_request", "The request is not valid", "The total is too large");
    return { settings, location, gstin: location.gstin, fy, lut, rates, lines: taxed, totals };
  }

  /** What stops this draft from being issued, in words for the person looking at it (S-SAL-03 compliance checks). */
  private async problems(tx: Tx, invoice: Invoice, now: Awaited<ReturnType<InvoicesService["compute"]>>): Promise<string[]> {
    const found: (string | false | null | undefined)[] = [];
    const { settings, location, lines, totals } = now;
    found.push(
      !lines.length && "Add at least one line",
      settings.currency !== "INR" && "Invoices are in rupees for now, and this gallery's currency is not INR",
      !settings.legal_name && "Add the gallery's legal name in Settings",
      !location.address && "Add the gallery location's address in Settings",
      totals.total_minor === 0 && lines.length > 0 && "The total is zero",
      invoice.schedule.length > 0 &&
        invoice.schedule.reduce((n, s) => n + s.amount_minor, 0) !== totals.total_minor &&
        "The payment schedule does not add up to the total",
    );
    // Over the discount limit only someone who may approve discounts can issue (§6.7).
    const listed = new Map(
      (await tx.query<{ id: string; price: number }>("SELECT id, retail_price_minor AS price FROM artworks WHERE id = ANY ($1::uuid[]) AND currency = 'INR' AND retail_price_minor > 0", [lines.flatMap((l) => l.artwork_id ?? [])])).rows.map((r) => [r.id, r.price]),
    );
    // A price agreed on an offer was decided there, for one of the work.
    const agreed = (await tx.query<{ artwork_id: string; amount_minor: number }>("SELECT artwork_id, amount_minor FROM offers WHERE invoice_id = $1", [invoice.id])).rows;
    const over = lines.filter((l) => {
      const offer = agreed.findIndex((o) => o.artwork_id === l.artwork_id && l.qty === 1 && l.taxable_minor >= o.amount_minor);
      if (offer >= 0 && agreed.splice(offer, 1)) return false;
      const full = Math.max(l.qty * l.unit_minor, l.qty * (listed.get(l.artwork_id ?? "") ?? 0));
      return overLimit(full, l.taxable_minor, settings.discount_limit_bps);
    });
    if (over.length && !(await unlimited(tx, "sales.discount.approve"))) {
      found.push(`${OVER_LIMIT} of ${settings.discount_limit_bps / 100}%: a director or the owner has to issue this`);
    }
    const margin = lines.flatMap((l) => (l.purchase_minor === null ? [] : (l.artwork_id ?? [])));
    if (margin.length) {
      found.push(!settings.margin_scheme && "The margin scheme is switched off in Tax and invoicing: charge GST on the whole price, or have it switched on");
      const others = (await tx.query<{ title: string }>("SELECT title FROM artworks WHERE id = ANY ($1::uuid[]) AND ownership <> 'owned' ORDER BY title", [margin])).rows;
      for (const w of others) found.push(`${w.title} does not belong to the gallery, so the margin scheme cannot be used for it`);
    }
    if (invoice.kind === "tax_invoice") {
      const exported = invoice.supply_type === "export";
      found.push(
        !now.gstin && !settings.gst_unregistered && "Add a GSTIN to the gallery location, or say in Tax and invoicing that the gallery is not registered for GST",
        !invoice.buyer_address && "Add the buyer's address",
        !invoice.place_of_supply && !exported && "Choose the place of supply",
      );
      if (now.gstin) {
        for (const hsn of new Set(lines.filter((l) => l.tax_rate_bps == null).map((l) => l.hsn))) {
          found.push(hsn ? `Add your accountant's rate for HSN ${hsn} in Tax and invoicing` : "Choose an HSN for every line");
        }
      }
      const pan = await this.buyerPan(tx, invoice, totals.total_minor);
      found.push(pan.needed && !pan.kind && "Add the buyer's PAN, or their declaration: the total is above the legal limit");
      found.push(...(await this.workProblems(tx, invoice, lines, exported)));
    }
    return found.filter((p): p is string => Boolean(p));
  }

  private async workProblems(tx: Tx, invoice: Invoice, lines: Line[], exported: boolean): Promise<string[]> {
    const { rows } = await tx.query<{ title: string; status: string; kind: string; treasure: boolean; held: boolean; uncovered: boolean }>(
      `SELECT a.title, a.status, e.kind, a.export_restriction <> 'none' OR r.art_treasure OR art_treasure(r.name) AS treasure, a.ownership = 'consigned' AND active_agreement(a.id) IS NULL AS uncovered,
              EXISTS (SELECT 1 FROM holds h JOIN contacts x ON x.id = h.contact_id WHERE h.edition_id = l.id AND ${LIVE} AND h.contact_id <> $2) AS held
         FROM unnest($1::uuid[]) AS l(id) JOIN editions e ON e.id = l.id JOIN artworks a ON a.id = e.artwork_id JOIN artists r ON r.id = a.artist_id`,
      [lines.flatMap((l) => l.edition_id ?? []), invoice.contact_id],
    );
    return rows.flatMap((w) => [
      ...(w.held ? [`${w.title} is on hold for someone else`] : []),
      ...(w.uncovered ? [`${w.title} is consigned but no signed agreement covers it today: see Consignments`] : []),
      ...(["available", "on_hold", "reserved"].includes(w.status) || (w.kind !== "numbered" && w.status === "sold") ? [] : [`${w.title} is ${w.status.replace(/_/g, " ")}, not available`]),
      ...(exported && w.treasure ? [`${w.title} is an antiquity or art treasure and cannot be exported`] : []),
    ]);
  }

  /** MG-2. A GSTIN contains its holder's PAN; otherwise the one on the contact, or a declaration, will do. */
  private async buyerPan(tx: Tx, invoice: Invoice, total: number): Promise<{ needed: boolean; kind: "pan" | "declaration" | null; value?: string; toJSON(): unknown }> {
    const limit = (await tx.query<{ v: number }>("SELECT legal_limit('pan_required_above') AS v")).rows[0]!.v;
    const needed = invoice.kind === "tax_invoice" && total > limit;
    const sealed = (await tx.query<{ v: Buffer | null }>("SELECT tax_id_enc AS v FROM contacts WHERE id = $1", [invoice.contact_id])).rows[0]?.v;
    const value = invoice.buyer_gstin ? invoice.buyer_gstin.slice(2, 12) : sealed ? open(config.fieldKey, (await tx.query("SELECT app_tenant() AS t")).rows[0].t, sealed) : undefined;
    const kind = value ? "pan" : invoice.buyer_tax_id_kind === "declaration" ? "declaration" : null;
    return { needed, kind, value, toJSON: () => ({ needed, kind }) }; // the PAN itself never leaves the API
  }

  // --- writing --------------------------------------------------------------------------------------------

  /** Keeps a draft's stored totals current for the list, and moves its version on. */
  private async store(tx: Tx, id: string) {
    const invoice = await this.lock(tx, id);
    await this.writeTotals(tx, invoice, await this.compute(tx, invoice, await this.lines(tx, id)));
  }

  private async writeTotals(tx: Tx, invoice: Invoice, now: Awaited<ReturnType<InvoicesService["compute"]>>) {
    for (const l of now.lines) {
      await tx.query("UPDATE invoice_lines SET tax_rate_bps = $2, cgst_minor = $3, sgst_minor = $4, igst_minor = $5 WHERE id = $1", [
        l.id, l.tax_rate_bps, l.cgst_minor, l.sgst_minor, l.igst_minor,
      ]);
    }
    const t = now.totals;
    await tx.query(
      "UPDATE invoices SET gstin = $2, fy = $3, taxable_minor = $4, cgst_minor = $5, sgst_minor = $6, igst_minor = $7, version = version + 1 WHERE id = $1",
      [invoice.id, now.gstin, now.fy, t.taxable_minor, t.cgst_minor, t.sgst_minor, t.igst_minor],
    );
  }
}
