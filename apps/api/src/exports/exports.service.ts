import { Injectable } from "@nestjs/common";
import { hasPermission, ownOnly, requirePermission } from "../access/access.js";
import { requireFresh } from "../auth/fresh.js";
import { toCsv } from "../common/csv.js";
import { Problem } from "../common/problem.js";
import { open, openBytes } from "../common/secret-box.js";
import { zip } from "../common/zip.js";
import { config } from "../config.js";
import { VISIBLE } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { today } from "../finance/tax.js";
import { downloadUrl } from "../inventory/cloudinary.js";
import { SECRETS, TABLES, describe, pathOf, type Column } from "./schema.js";

export type ExportKind = "full" | "inventory" | "contacts";
export const EXPORT_KINDS = ["full", "inventory", "contacts"] as const;
const NEEDS: Record<ExportKind, string> = { full: "data.export.full", inventory: "inventory.export.run", contacts: "crm.contact.export" };
/** What a person must still be able to read when they download an export that someone approved. */
const READS: Record<ExportKind, string> = { full: "data.export.full", inventory: "inventory.work.read", contacts: "crm.contact.read" };
/** After how many years without anything happening a contact can be deleted; also in data_rules. */
export const QUIET_YEARS = [1, 2, 3, 5, 8];
/** Working data, not records. Every other table with a gallery's rows is exported, also ones added later. */
const NOT_RECORDS = ["outbox", "idempotency_keys", "imports"];
/** Attached files that go into one export, in bytes. shortcut: the zip is made in memory; raise it when exports become a job. */
const MAX_ATTACHED = 200 * 1024 * 1024;

type Row = Record<string, unknown>;
interface Sheet {
  head: string[];
  rows: unknown[][];
}

const rupees = (minor: unknown) => (typeof minor === "number" ? (minor / 100).toFixed(2) : null);
const cm = (mm: unknown) => (typeof mm === "number" ? mm / 10 : null);
const csv = (s: Sheet) => toCsv([s.head, ...s.rows]);
const NOT_FOUND = new Problem(404, "not_found", "Not found");

const README = `This is everything Gallery OS holds for your gallery.

For people
  inventory.csv, contacts.csv, invoices.csv   open in any spreadsheet program
  images.csv                                  a link to each original image, video and voice note; the links stop working when this export expires
  files/                                      files kept with works, artists and contacts, and those sent in conversations

For another system
  data/<table>.csv    every record, one file for each kind; ids link them to each other
  data.json           the same records in one file, with amounts in paise (columns ending in _minor)
  schema/tables.csv   what each table holds
  schema/columns.csv  what each column holds, which record it links to and which values it can have

In the CSV files amounts are in rupees (or the currency beside them), sizes in millimetres unless the column says cm, and times in UTC.
people.csv lists the staff that ids such as created_by refer to. Tax ids (PAN) are included, so keep this file safe.
Secret keys of connected services are left out. Papers you sent us to verify the gallery are not in here either.
Up to 200 MB of attached files are included, the newest first. For any other, the file column of record_files or message_files says so:
download it from its record.
`;

/**
 * S-SET-07: take data out. Asking needs a fresh sign-in or somebody's approval (§6.7); the link works for a day and
 * only for that person.
 * shortcut: built while it downloads and held in memory, so no copy is stored; make it a job that writes to private
 * storage when a gallery's export takes longer than a request may. A scheduled copy is therefore a reminder with a link.
 */
@Injectable()
export class ExportsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      const { rows } = await tx.query(
        `SELECT e.id, e.kind, e.created_at, e.expires_at, e.expires_at <= now() AS expired, e.downloads, e.row_counts, u.display_name AS by, e.requested_by = app_user() AS mine, e.scheduled
           FROM exports e JOIN users u ON u.id = e.requested_by WHERE e.requested_by = app_user() OR $1 ORDER BY e.id DESC LIMIT 50`,
        [await hasPermission(tx, "data.export.full")],
      );
      return { exports: rows };
    });
  }

  create(actor: Actor, kind: ExportKind) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, NEEDS[kind]);
      requireFresh(actor);
      return this.allowIn(tx, kind, actor.userId!, null);
    });
  }

  /** Scheduled copies and how long quiet contacts are kept, with how many contacts each choice would delete today. */
  rules(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, NEEDS.full);
      const { rows } = await tx.query(
        `SELECT d.copies, d.next_copy_on::text AS next_copy_on, u.display_name AS copies_for, d.contacts_years, d.contacts_from::text AS contacts_from
           FROM (SELECT 1) one LEFT JOIN data_rules d ON true LEFT JOIN users u ON u.id = d.copies_for`,
      );
      const quiet = await tx.query(
        `SELECT y.years, count(q.contact_id)::int AS contacts FROM unnest($1::int[]) y (years) LEFT JOIN my_quiet_contacts() q ON q.last_at < now() - make_interval(years => y.years) GROUP BY 1 ORDER BY 1`,
        [QUIET_YEARS],
      );
      return { ...rows[0], quiet: quiet.rows };
    });
  }

  /** The first copy comes within the hour, the next ones a week or a month apart. */
  setCopies(actor: Actor, every: "week" | "month" | null) {
    return this.rule(actor, { copies: every }, async (tx) => {
      await tx.query(
        `INSERT INTO data_rules (tenant_id, copies, copies_for, next_copy_on) VALUES (app_tenant(), $1, app_user(), CASE WHEN $1::text IS NOT NULL THEN $2::date END)
         ON CONFLICT (tenant_id) DO UPDATE SET copies = excluded.copies, copies_for = excluded.copies_for, next_copy_on = excluded.next_copy_on`,
        [every, today()],
      );
    });
  }

  /** Starts after a week, so that a wrong choice can be taken back before anything is gone. Saving the same choice again changes nothing. */
  setContacts(actor: Actor, years: number | null) {
    return this.rule(actor, { contacts_years: years }, async (tx) => {
      await tx.query(
        `INSERT INTO data_rules AS d (tenant_id, contacts_years, contacts_from) VALUES (app_tenant(), $1, CASE WHEN $1::int IS NOT NULL THEN $2::date + 7 END)
         ON CONFLICT (tenant_id) DO UPDATE SET contacts_years = excluded.contacts_years, contacts_from = excluded.contacts_from WHERE d.contacts_years IS DISTINCT FROM excluded.contacts_years`,
        [years, today()],
      );
    });
  }

  private rule(actor: Actor, diff: Row, change: (tx: Tx) => Promise<void>) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, NEEDS.full);
      requireFresh(actor);
      await change(tx);
      await audit(tx, "tenant.data_rules", "tenant", actor.tenantId!, diff);
      return {};
    });
  }

  /** For `userId` to download. The acting person must be allowed to export this themselves. */
  async allowIn(tx: Tx, kind: ExportKind, userId: string, approvalId: string | null) {
    await requirePermission(tx, NEEDS[kind]);
    const id = uuidv7();
    await tx.query("INSERT INTO exports (id, tenant_id, kind, requested_by, approval_id) VALUES ($1, app_tenant(), $2, $3, $4)", [id, kind, userId, approvalId]);
    await audit(tx, "export.create", "export", id, { kind, for: userId });
    return { id };
  }

  /** How many rows an export of this kind would hold for the acting person: what an approver is asked about. */
  async size(tx: Tx, kind: "inventory" | "contacts"): Promise<number> {
    return (await (kind === "inventory" ? this.inventory(tx) : this.contacts(tx))).rows.length;
  }

  download(actor: Actor, id: string): Promise<{ name: string; type: string; body: Buffer }> {
    return this.db.tx(actor, async (tx) => {
      const e = (await tx.query<{ kind: ExportKind; expires_at: Date; scheduled: boolean }>("SELECT kind, expires_at, scheduled FROM exports WHERE id = $1 AND requested_by = app_user()", [id])).rows[0];
      if (!e) throw NOT_FOUND;
      if (e.expires_at <= new Date()) throw new Problem(410, "expired", "This export has expired", "Ask for a new one");
      await requirePermission(tx, READS[e.kind]);
      if (e.scheduled) requireFresh(actor); // the others asked for it when they were made
      const { name } = (await tx.query("SELECT slug AS name FROM tenants WHERE id = app_tenant()")).rows[0];
      let counts: Record<string, number>;
      let body: Buffer;
      if (e.kind === "full") {
        const files = await this.everything(tx, actor.tenantId!, e.expires_at);
        counts = files.counts;
        body = zip(files.files);
      } else {
        const sheet = await (e.kind === "inventory" ? this.inventory(tx) : this.contacts(tx));
        counts = { [e.kind]: sheet.rows.length };
        body = Buffer.from(csv(sheet));
      }
      await tx.query("UPDATE exports SET downloads = downloads + 1, downloaded_at = now(), row_counts = $2 WHERE id = $1", [id, JSON.stringify(counts)]);
      await audit(tx, "export.download", "export", id, { kind: e.kind, rows: counts });
      return { name: `${name}-${e.kind}-${today()}.${e.kind === "full" ? "zip" : "csv"}`, type: e.kind === "full" ? "application/zip" : "text/csv; charset=utf-8", body };
    });
  }

  // --- the sheets for people ---------------------------------------------------------------------------------

  /** Column names that an import recognises, so the file can go into another gallery. */
  private async inventory(tx: Tx): Promise<Sheet> {
    const [price, cost] = [await hasPermission(tx, "inventory.price.read"), await hasPermission(tx, "inventory.cost.read")];
    const { rows } = await tx.query(
      `SELECT a.*, r.name AS artist FROM artworks a JOIN artists r ON r.id = a.artist_id ORDER BY a.inventory_no`,
    );
    return {
      head: [
        "Inventory number", "Artist", "Title", "Year", "Medium", "Category", "Style", "Subject", "Height (cm)", "Width (cm)", "Depth (cm)", "Framed size (cm)", "Edition size", "Availability", "Ownership",
        ...(price ? ["Price"] : []), ...(cost ? ["Cost price"] : []), "Currency", "Description", "Provenance", "Exhibition history", "On the public site",
      ],
      rows: rows.map((a) => [
        a.inventory_no, a.artist, a.title, a.year_made, a.medium, a.category, a.style?.replaceAll("_", " "), a.subject?.replaceAll("_", " "), cm(a.height_mm), cm(a.width_mm), cm(a.depth_mm), [a.framed_height_mm, a.framed_width_mm, a.framed_depth_mm].filter(Boolean).map(cm).join(" x "), a.edition_size, a.status.replaceAll("_", " "),
        a.ownership.replaceAll("_", " "), ...(price ? [rupees(a.retail_price_minor)] : []), ...(cost ? [rupees(a.cost_price_minor)] : []), a.currency, a.about, a.provenance, a.exhibition_history, a.published_at ? "yes" : "no",
      ]),
    };
  }

  private async contacts(tx: Tx): Promise<Sheet> {
    const { rows } = await tx.query(
      `SELECT c.*, c.follow_up_on::text AS follow_up, u.display_name AS advisor, contact_news(c.id) AS news
         FROM contacts c LEFT JOIN users u ON u.id = c.advisor_id WHERE c.merged_into IS NULL AND c.erasure_requested_at IS NULL AND ${VISIBLE("$1")} ORDER BY c.full_name, c.id`,
      [await ownOnly(tx, "crm.contact.read")],
    );
    return {
      head: ["Name", "Email", "Phone", "Type", "Tags", "Interests", "Budget", "Advisor", "Added", "Agreed to news by email", "Agreed to news by WhatsApp", "Follow up on", "Follow up about"],
      rows: rows.map((c) => [c.full_name, c.email, c.phone, c.types.join("; "), c.tags.join("; "), c.interests.join("; "), c.budget_band, c.advisor, c.created_at, c.news.includes("email_marketing") ? "yes" : "no", c.news.includes("whatsapp_marketing") ? "yes" : "no", c.follow_up, c.follow_up_note]),
    };
  }

  private async invoices(tx: Tx): Promise<Sheet> {
    const { rows } = await tx.query(
      `SELECT i.*, (SELECT sum(p.amount_minor) FROM payments p WHERE p.invoice_id = i.id AND p.status = 'captured') AS received,
              (SELECT sum(r.amount_minor) FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE p.invoice_id = i.id) AS refunded,
              (SELECT sum(gst_value(l.taxable_minor, l.purchase_minor)) FROM invoice_lines l WHERE l.invoice_id = i.id) AS gst_value
         FROM invoices i ORDER BY i.issued_at NULLS LAST, i.id`,
    );
    return {
      head: ["Number", "Kind", "Status", "Issued", "Due", "Buyer", "Buyer GSTIN", "Place of supply", "Before tax", "GST charged on", "CGST", "SGST", "IGST", "Total", "Received", "Refunded", "Currency"],
      rows: rows.map((i) => [
        i.number, i.kind.replaceAll("_", " "), i.status, i.issued_at, i.due_on, i.buyer_name, i.buyer_gstin, i.place_of_supply,
        ...[i.taxable_minor, Number(i.gst_value ?? 0), i.cgst_minor, i.sgst_minor, i.igst_minor, i.total_minor, Number(i.received ?? 0), Number(i.refunded ?? 0)].map(rupees), i.currency,
      ]),
    };
  }

  // --- everything --------------------------------------------------------------------------------------------

  private async everything(tx: Tx, tenantId: string, expires: Date) {
    const { rows: tables } = await tx.query<{ name: string; columns: string[] }>(
      `SELECT c.table_name AS name, array_agg(c.column_name::text ORDER BY c.ordinal_position) AS columns
         FROM information_schema.columns c JOIN pg_class k ON k.oid = format('public.%I', c.table_name)::regclass AND k.relkind = 'r'
        WHERE c.table_schema = 'public' AND has_table_privilege(k.oid, 'SELECT') AND NOT c.table_name = ANY ($1)
          AND (c.table_name = 'tenants' OR EXISTS (SELECT 1 FROM information_schema.columns t WHERE t.table_schema = 'public' AND t.table_name = c.table_name AND t.column_name = 'tenant_id'))
        GROUP BY c.table_name ORDER BY 1`,
      [NOT_RECORDS],
    );
    const data: Record<string, Row[]> = {};
    const files: Record<string, string | Buffer> = { "README.txt": README };
    let room = MAX_ATTACHED;
    for (const { name, columns } of tables) {
      // Names come from the catalogue. The gallery is named here too, not only by row security: shared roles are not records.
      const left = [...SECRETS, "data_enc"];
      const rows = (await tx.query<{ r: Row }>(`SELECT to_jsonb(t) - $1::text[] AS r FROM "${name}" t WHERE ${name === "tenants" ? "id" : "tenant_id"} = app_tenant()`, [left])).rows.map(({ r }) => {
        for (const c of columns) {
          if (!c.endsWith("_enc") || left.includes(c)) continue;
          r[c.slice(0, -4)] = r[c] ? open(config.fieldKey, tenantId, Buffer.from(String(r[c]).slice(2), "hex")) : null;
          delete r[c];
        }
        return r;
      });
      data[name] = rows;
      const attached = columns.includes("data_enc");
      if (attached) {
        for (const r of rows.sort((a, b) => String(b.id).localeCompare(String(a.id)))) {
          room -= Number(r.size);
          r.file = "left out, download it from its record";
          if (room < 0) continue;
          const path = pathOf(name, String(r.id), String(r.file_name));
          const { data_enc } = (await tx.query(`SELECT data_enc FROM "${name}" WHERE id = $1`, [r.id])).rows[0];
          try {
            files[path] = openBytes(config.fieldKey, tenantId, data_enc);
            r.file = path;
          } catch {
            r.file = "damaged, could not be opened"; // one bad file must not keep everything else from the gallery
          }
        }
      }
      const shown = columns.filter((c) => c !== "tenant_id" && !SECRETS.includes(c)).map((c) => (c === "data_enc" ? "file" : c.replace(/_enc$/, "")));
      files[`data/${name}.csv`] = csv({
        head: shown.map((c) => c.replace(/_minor$/, "")),
        rows: rows.map((r) => shown.map((c) => (c.endsWith("_minor") ? rupees(r[c]) : r[c]))),
      });
    }
    const people = (await tx.query("SELECT id, display_name, email, phone FROM users WHERE id IN (SELECT user_id FROM memberships)")).rows;
    data.people = people;
    files["people.csv"] = csv({ head: ["Id", "Name", "Email", "Phone"], rows: people.map((p) => [p.id, p.display_name, p.email, p.phone]) });
    files["inventory.csv"] = csv(await this.inventory(tx));
    files["contacts.csv"] = csv(await this.contacts(tx));
    files["invoices.csv"] = csv(await this.invoices(tx));
    const images = (await tx.query("SELECT x.*, a.inventory_no, a.title FROM (SELECT subject_type, subject_id, storage_key, alt_text, credit, role, visibility, rights_status, rights_expires_on::text AS rights_expires_on, sort_order, 'image' AS kind FROM media UNION ALL SELECT subject_type, subject_id, provider_ref, title, NULL, role, visibility, rights_basis, NULL, 1000000, 'video' FROM media_links WHERE url IS NULL) x JOIN artworks a ON a.id = x.subject_id AND x.subject_type = 'artwork' ORDER BY a.inventory_no, x.sort_order")).rows;
    files["images.csv"] = csv({
      head: ["Inventory number", "Title", "Description", "Credit", "Shows", "Visibility", "Rights", "Rights end", "Link"],
      rows: images.map((m) => [m.inventory_no, m.title, m.alt_text, m.credit, m.role, m.visibility, m.rights_status, m.rights_expires_on, config.cloudinary && downloadUrl(config.cloudinary, m.storage_key, expires, Date.now(), m.kind)]),
    });
    files["schema/tables.csv"] = csv({ head: ["Table", "What it holds", "Records"], rows: tables.map(({ name }) => [name, TABLES[name] ?? null, data[name]!.length]) });
    files["schema/columns.csv"] = csv({ head: ["Table", "Column", "Holds", "Links to", "Can be", "Note"], rows: (await this.columns(tx, tables.map((t) => t.name))).map(describe) });
    files["data.json"] = JSON.stringify(data);
    return { files, counts: Object.fromEntries(Object.entries(data).flatMap(([name, rows]) => (rows.length ? [[name, rows.length]] : []))) };
  }

  /** Straight from the database, so it is never behind. A link by gallery and id counts as one by id. */
  private async columns(tx: Tx, tables: string[]): Promise<Column[]> {
    const { rows } = await tx.query<Column>(
      `SELECT c.table_name AS "table", c.column_name AS name, c.data_type AS type,
              (SELECT CASE WHEN f.relname = 'users' THEN 'people' ELSE f.relname END || '.' || fa.attname
                 FROM pg_constraint k JOIN pg_class f ON f.oid = k.confrelid, unnest(k.conkey, k.confkey) AS u(col, fcol) JOIN pg_attribute fa ON fa.attnum = u.fcol
                WHERE k.conrelid = a.attrelid AND k.contype = 'f' AND u.col = a.attnum AND fa.attrelid = k.confrelid ORDER BY k.conname LIMIT 1) AS links_to,
              (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid = a.attrelid AND k.contype = 'c' AND k.conkey = ARRAY[a.attnum] AND pg_get_constraintdef(k.oid) LIKE '%ANY (ARRAY[%' ORDER BY k.conname LIMIT 1) AS rule
         FROM information_schema.columns c JOIN pg_attribute a ON a.attrelid = format('public.%I', c.table_name)::regclass AND a.attname = c.column_name
        WHERE c.table_schema = 'public' AND c.table_name = ANY ($1) AND c.column_name <> 'tenant_id' AND NOT c.column_name = ANY ($2) ORDER BY c.table_name, c.ordinal_position`,
      [tables, SECRETS],
    );
    return rows;
  }
}
