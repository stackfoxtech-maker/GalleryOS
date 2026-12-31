import { Injectable } from "@nestjs/common";
import { hasPermission, ownOnly, requirePermission } from "../access/access.js";
import { slugify, withSuffix } from "../account/slug.js";
import { parseCsv, toCsv } from "../common/csv.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { contactRow, FIELDS, guess, workRow, type ContactRow, type Mapping, type Options, type WorkRow } from "./fields.js";

export type Kind = "works" | "contacts";
export const MAX_ROWS = 2000;
const MAX_COLUMNS = 100;
const NOT_FOUND = new Problem(404, "not_found", "Not found");

interface Import {
  id: string;
  kind: Kind;
  file_name: string;
  columns: string[];
  rows: string[][];
  mapping: Mapping;
  options: Options;
  status: "new" | "done" | "undone";
  created_count: number;
  failed: { row: number; error: string; cells: string[] }[];
  images: { id: string; file: string }[];
  kept_count: number | null;
}

/**
 * S-INV-06: a spreadsheet becomes works or contacts. Nothing is written until someone has seen the dry run; rows
 * with problems stay out and can be downloaded, and an import can be undone.
 * shortcut: CSV only (Excel saves it), up to 2,000 rows a file, and no saved mapping templates: the last mapping
 * of the same header row is used again.
 */
@Injectable()
export class ImportsService {
  constructor(private readonly db: Db) {}

  list(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      const kinds = await this.kinds(tx);
      const { rows } = await tx.query(
        `SELECT i.id, i.kind, i.file_name, i.status, i.created_count, jsonb_array_length(i.failed) AS failed_count, i.kept_count, i.created_at, u.display_name AS by
           FROM imports i JOIN users u ON u.id = i.created_by WHERE i.kind = ANY ($1) AND (i.kind <> 'works' OR i.created_by = app_user() OR $2) ORDER BY i.id DESC LIMIT 50`,
        [kinds, await hasPermission(tx, "inventory.cost.read")],
      );
      return { imports: rows };
    });
  }

  create(actor: Actor, kind: Kind, fileName: string, csv: string) {
    const [columns, ...rows] = parseCsv(csv);
    if (!columns || !rows.length) throw new Problem(400, "invalid_request", "This file has no rows", "The first row must be the column names, with at least one row under it");
    if (rows.length > MAX_ROWS) throw new Problem(400, "invalid_request", "This file is too long", `Split it into files of at most ${MAX_ROWS} rows; it has ${rows.length}`);
    if (columns.length > MAX_COLUMNS) throw new Problem(400, "invalid_request", "This file has too many columns");
    if (csv.includes("\u0000") || csv.startsWith("PK")) throw new Problem(400, "invalid_request", "This is not a CSV file", "In Excel, choose File, Save as, CSV UTF-8");
    return this.db.tx(actor, async (tx) => {
      await this.allow(tx, kind);
      const id = uuidv7();
      const before = (await tx.query("SELECT mapping, options FROM imports WHERE kind = $1 AND columns = $2 AND status <> 'new' ORDER BY id DESC LIMIT 1", [kind, JSON.stringify(columns)])).rows[0];
      await tx.query(
        `INSERT INTO imports (id, tenant_id, kind, file_name, columns, rows, mapping, options, created_by) VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, app_user())`,
        [id, kind, fileName, JSON.stringify(columns), JSON.stringify(rows), JSON.stringify(before?.mapping ?? guess(kind, columns)), JSON.stringify(before?.options ?? { unit: "cm", status: "available" })],
      );
      await audit(tx, "import.upload", "import", id, { kind, file_name: fileName, rows: rows.length });
      return { id };
    });
  }

  /** The mapping, and what importing with it would do. */
  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const { rows, failed, ...i } = await this.find(tx, id);
      const fields = await this.fields(tx, i.kind);
      if (i.status !== "new") return { ...i, fields, failed_count: failed.length, images: await this.images(tx, i.images) };
      const check = await this.check(tx, { ...i, rows, failed });
      return {
        ...i, fields, rows: rows.length, sample: rows.slice(0, 3), images: [],
        check: { ready: check.good.length, new_artists: check.newArtists, failed: check.failed.slice(0, 50).map(({ row, error }) => ({ row, error })), failed_count: check.failed.length },
      };
    });
  }

  map(actor: Actor, id: string, mapping: Mapping, options: Options) {
    return this.db.tx(actor, async (tx) => {
      const i = await this.open(tx, id);
      const allowed = new Set((await this.fields(tx, i.kind)).map((f) => f.key));
      const clean = Object.fromEntries(Object.entries(mapping).filter(([key, at]) => allowed.has(key) && at < i.columns.length));
      await tx.query("UPDATE imports SET mapping = $2, options = $3 WHERE id = $1", [id, JSON.stringify(clean), JSON.stringify(options)]);
      return { id };
    });
  }

  /** `expected` is the number of good rows the person saw, so a change since the dry run is noticed. */
  run(actor: Actor, id: string, expected: number) {
    return this.db.tx(actor, async (tx) => {
      const i = await this.open(tx, id);
      const { good, failed } = await this.check(tx, i);
      if (good.length !== expected) throw new Problem(409, "changed", "The result has changed", "Look at the dry run again, then import");
      if (!good.length) throw new Problem(409, "nothing_to_import", "No row can be imported yet");
      const images = i.kind === "works" ? await this.insertWorks(tx, id, good as Good<WorkRow>[]) : await this.insertContacts(tx, id, good as Good<ContactRow>[]);
      await tx.query("UPDATE imports SET status = 'done', done_at = now(), rows = '[]', created_count = $2, failed = $3, images = $4 WHERE id = $1", [
        id, good.length, JSON.stringify(failed), JSON.stringify(images),
      ]);
      await audit(tx, "import.run", "import", id, { kind: i.kind, created: good.length, failed: failed.length });
      return { id, created: good.length, failed: failed.length };
    });
  }

  undo(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const i = await this.find(tx, id, true);
      if (i.status !== "done") throw new Problem(409, "not_undoable", "There is nothing to undo");
      const kept = (await tx.query<{ kept: number }>("SELECT undo_import($1) AS kept", [id])).rows[0]!.kept;
      await tx.query("UPDATE imports SET status = 'undone', kept_count = $2, images = '[]' WHERE id = $1", [id, kept]);
      await audit(tx, "import.undo", "import", id, { kept });
      return { id, removed: i.created_count - kept, kept };
    });
  }

  /** The rows left out, as they came, with the reason in a last column. */
  failed(actor: Actor, id: string): Promise<string> {
    return this.db.tx(actor, async (tx) => {
      const i = await this.find(tx, id);
      const failed = i.status === "new" ? (await this.check(tx, i)).failed : i.failed;
      return toCsv([[...i.columns, "Problem"], ...failed.map((f) => [...i.columns.map((_, n) => f.cells[n] ?? ""), f.error])]);
    });
  }

  // --- the dry run -------------------------------------------------------------------------------------------

  private async check(tx: Tx, i: Import) {
    const good: Good<WorkRow | ContactRow>[] = [];
    const failed: Import["failed"] = [];
    const seen = new Set<string>();
    const mapping = Object.fromEntries((await this.fields(tx, i.kind)).flatMap((f) => (i.mapping[f.key] === undefined ? [] : [[f.key, i.mapping[f.key]!]])));
    const known = new Set(
      (await tx.query<{ v: string }>(i.kind === "works" ? "SELECT upper(inventory_no) AS v FROM artworks" : "SELECT email AS v FROM contacts WHERE email IS NOT NULL AND merged_into IS NULL")).rows.map((r) => r.v),
    );
    for (const [n, cells] of i.rows.entries()) {
      const row = i.kind === "works" ? workRow(cells, mapping, i.options) : contactRow(cells, mapping);
      let error = "error" in row ? row.error : null;
      if ("input" in row) {
        const key = "inventory_no" in row.input ? row.input.inventory_no?.toUpperCase() : (row.input as { email: string | null }).email;
        if (key && known.has(key)) error = i.kind === "works" ? `${key} is already in the inventory` : `${key} is already a contact`;
        else if (key && seen.has(key)) error = `${key} is in this file twice`;
        else if (key) seen.add(key);
      }
      if (error) failed.push({ row: n + 2, error, cells }); // as the spreadsheet numbers it
      else good.push(row as Good<WorkRow | ContactRow>);
    }
    const artists = new Set((await tx.query<{ n: string }>("SELECT lower(name) AS n FROM artists")).rows.map((r) => r.n));
    const newArtists = artistNames(good).filter((name) => name && !artists.has(name.toLowerCase()));
    return { good, failed, newArtists };
  }

  private async insertWorks(tx: Tx, importId: string, good: Good<WorkRow>[]) {
    // One automatic number at a time per gallery, as when a work is added by hand.
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('inventory_no' || app_tenant()::text, 0))");
    let next = (await tx.query<{ n: number }>("SELECT coalesce(max(substring(inventory_no FROM '^GOS-([0-9]{1,9})$')::int), 0) + 1 AS n FROM artworks")).rows[0]!.n;
    const given = new Set(good.map((g) => g.input.inventory_no?.toUpperCase()));
    const number = () => {
      let made;
      do made = `GOS-${String(next++).padStart(4, "0")}`;
      while (given.has(made));
      return made;
    };
    const names = artistNames(good);
    await tx.query(
      `INSERT INTO artists (id, tenant_id, name, import_id) SELECT x.id, app_tenant(), x.name, $3 FROM unnest($1::uuid[], $2::text[]) AS x(id, name)
        WHERE NOT EXISTS (SELECT 1 FROM artists a WHERE lower(a.name) = lower(x.name))`,
      [names.map(() => uuidv7()), names, importId],
    );
    const artists = new Map((await tx.query<{ id: string; n: string }>("SELECT DISTINCT ON (lower(name)) id, lower(name) AS n FROM artists ORDER BY lower(name), id")).rows.map((r) => [r.n, r.id]));
    const [canPrice, canCost] = [await hasPermission(tx, "inventory.price.write"), await hasPermission(tx, "inventory.cost.read")];
    const works = good.map(({ input, artist }) => ({
      ...input,
      id: uuidv7(),
      artist_id: artists.get(artist.toLowerCase()),
      inventory_no: input.inventory_no ?? number(),
      slug: withSuffix(slugify(`${artist} ${input.title}`)),
      retail_price_minor: canPrice ? input.retail_price_minor : null,
      cost_price_minor: canPrice && canCost ? input.cost_price_minor : null,
    }));
    await tx.query(
      `INSERT INTO artworks (id, tenant_id, artist_id, inventory_no, slug, title, year_made, medium, about, category, height_mm, width_mm, depth_mm, edition_size,
                             status, ownership, retail_price_minor, cost_price_minor, currency, price_visibility, ai_declaration, import_id,
                             framed_height_mm, framed_width_mm, framed_depth_mm, provenance, exhibition_history, style, subject)
       SELECT w.id, app_tenant(), w.artist_id, w.inventory_no, w.slug, w.title, w.year_made, w.medium, w.about, w.category, w.height_mm, w.width_mm, w.depth_mm, w.edition_size,
              w.status, w.ownership, w.retail_price_minor, w.cost_price_minor, t.currency, w.price_visibility, w.ai_declaration, $2,
              w.framed_height_mm, w.framed_width_mm, w.framed_depth_mm, w.provenance, w.exhibition_history, w.style, w.subject
         FROM jsonb_to_recordset($1::jsonb) AS w(id uuid, artist_id uuid, inventory_no text, slug text, title text, year_made int, medium text, about text, category text,
              height_mm int, width_mm int, depth_mm int, edition_size int, status text, ownership text, retail_price_minor bigint, cost_price_minor bigint,
              price_visibility text, ai_declaration text, framed_height_mm int, framed_width_mm int, framed_depth_mm int, provenance text, exhibition_history text,
              style text, subject text) JOIN tenants t ON t.id = app_tenant()`,
      [JSON.stringify(works), importId],
    );
    return good.flatMap((g, n) => (g.image ? [{ id: works[n]!.id, file: g.image }] : []));
  }

  private async insertContacts(tx: Tx, importId: string, good: Good<ContactRow>[]) {
    await tx.query(
      `INSERT INTO contacts (id, tenant_id, full_name, email, phone, types, tags, interests, budget_band, import_id)
       SELECT c.id, app_tenant(), c.full_name, c.email, c.phone, c.types, c.tags, c.interests, c.budget_band, $2
         FROM jsonb_to_recordset($1::jsonb) AS c(id uuid, full_name text, email text, phone text, types text[], tags text[], interests text[], budget_band text)`,
      [JSON.stringify(good.map((g) => ({ ...g.input, id: uuidv7() }))), importId],
    );
    return [];
  }

  /** Works of this import that still have no image, for matching files by name. */
  private async images(tx: Tx, images: Import["images"]) {
    const { rows } = await tx.query(
      `SELECT a.id, a.title, a.inventory_no, x.file FROM jsonb_to_recordset($1::jsonb) AS x(id uuid, file text) JOIN artworks a ON a.id = x.id
        WHERE NOT EXISTS (SELECT 1 FROM media m WHERE m.subject_type = 'artwork' AND m.subject_id = a.id) ORDER BY a.id`,
      [JSON.stringify(images)],
    );
    return rows;
  }

  // --- access ------------------------------------------------------------------------------------------------

  private async kinds(tx: Tx): Promise<Kind[]> {
    const found: Kind[] = [];
    if (await hasPermission(tx, "inventory.import.run")) found.push("works");
    // Someone who only sees their own contacts would not see what they imported.
    if (!(await ownOnly(tx, "crm.contact.write"))) found.push("contacts");
    if (!found.length) await requirePermission(tx, "inventory.import.run");
    return found;
  }

  private async allow(tx: Tx, kind: Kind) {
    if (!(await this.kinds(tx)).includes(kind)) throw new Problem(403, "forbidden", "You do not have access to this");
  }

  private async fields(tx: Tx, kind: Kind) {
    const found = [];
    for (const { names: _, needs, ...f } of FIELDS[kind]) if (!needs || (await hasPermission(tx, needs))) found.push(f);
    return found;
  }

  private async find(tx: Tx, id: string, lock = false): Promise<Import> {
    const { rows } = await tx.query<Import>(
      `SELECT id, kind, file_name, columns, rows, mapping, options, status, created_count, failed, images, kept_count FROM imports
        WHERE id = $1 AND (kind <> 'works' OR created_by = app_user() OR $2) ${lock ? "FOR UPDATE" : ""}`,
      [id, await hasPermission(tx, "inventory.cost.read")], // a file may hold cost prices
    );
    if (!rows[0]) throw NOT_FOUND;
    await this.allow(tx, rows[0].kind);
    return rows[0];
  }

  private async open(tx: Tx, id: string): Promise<Import> {
    const i = await this.find(tx, id, true);
    if (i.status !== "new") throw new Problem(409, "already_imported", "This file is already imported");
    return i;
  }
}

type Good<T> = Extract<T, { input: unknown }>;

/** Each artist once, spelled as in the first row. */
function artistNames(good: { artist: string }[]): string[] {
  const names = new Map<string, string>();
  for (const { artist } of good) if (!names.has(artist.toLowerCase())) names.set(artist.toLowerCase(), artist);
  return [...names.values()];
}
