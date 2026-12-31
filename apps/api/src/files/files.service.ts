import { Injectable } from "@nestjs/common";
import { ownOnly, requirePermission } from "../access/access.js";
import { checked, filesOn, type NewFile } from "../common/files.js";
import { Problem } from "../common/problem.js";
import { openBytes, seal } from "../common/secret-box.js";
import { config } from "../config.js";
import { checkContact, VISIBLE } from "../crm/contacts.service.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { flagOn, requireFlag } from "../system/flags.js";

/** What files can be put with, and the permission that shows, adds and removes them: papers may name prices and people, so reading the record is not enough. */
const RECORDS = {
  artwork: { column: "artwork_id", needs: "inventory.work.write" },
  artist: { column: "artist_id", needs: "inventory.work.write" },
  contact: { column: "contact_id", needs: "crm.contact.write" },
} as const;
export type RecordKind = keyof typeof RECORDS;
export const RECORD_KINDS = Object.keys(RECORDS) as RecordKind[];
interface Of {
  kind: RecordKind;
  id: string;
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const MAX_FILES = 50;

/**
 * PRV-002 "attachments on records in R1": a bill, a valuation or a signed paper kept with its work, artist or contact.
 * Only the gallery sees them. They are checked for malware and stored sealed.
 * shortcut: kept in the database, as files in messages are; move both to private object storage when they reach some GB.
 */
@Injectable()
export class FilesService {
  constructor(private readonly db: Db) {}

  list(actor: Actor, of: Of) {
    return this.db.tx(actor, async (tx) => {
      await this.allowed(tx, of);
      const { rows } = await tx.query(
        `SELECT f.id, f.file_name AS name, f.label, f.size, f.created_at, u.display_name AS by FROM record_files f JOIN users u ON u.id = f.uploaded_by
          WHERE f.${RECORDS[of.kind].column} = $1 ORDER BY f.id DESC`,
        [of.id],
      );
      return { files: rows, files_on: filesOn() && (await flagOn(tx, "record_files")) };
    });
  }

  async add(actor: Actor, of: Of, label: string | null, file: NewFile) {
    await this.db.tx(actor, (tx) => this.open(tx, of)); // before the scanner is asked for somebody who may not add it
    const { name, mime, data } = await checked(file);
    return this.db.tx(actor, async (tx) => {
      await requireFlag(tx, "record_files");
      await this.open(tx, of);
      const { column } = RECORDS[of.kind];
      const { count } = (await tx.query(`SELECT count(*)::int AS count FROM record_files WHERE ${column} = $1`, [of.id])).rows[0];
      if (count >= MAX_FILES) throw new Problem(409, "too_many", `Up to ${MAX_FILES} files`, "Remove one first");
      const id = uuidv7();
      await tx.query(
        `INSERT INTO record_files (id, tenant_id, ${column}, label, file_name, mime, size, data_enc, uploaded_by) VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, app_user())`,
        [id, of.id, label, name, mime, data.length, seal(config.fieldKey, actor.tenantId!, data)],
      );
      await audit(tx, "file.add", of.kind, of.id, { file: id, name, label });
      return { id };
    });
  }

  read(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const file = await this.find(tx, id);
      await this.allowed(tx, file.of);
      const { data_enc } = (await tx.query("SELECT data_enc FROM record_files WHERE id = $1", [id])).rows[0];
      return { mime: file.mime, name: file.name, data: openBytes(config.fieldKey, actor.tenantId!, data_enc) };
    });
  }

  remove(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const { of, name, label } = await this.find(tx, id);
      await this.open(tx, of);
      await tx.query("DELETE FROM record_files WHERE id = $1", [id]);
      await audit(tx, "file.remove", of.kind, of.id, { file: id, name, label });
      return { id };
    });
  }

  private async find(tx: Tx, id: string): Promise<{ of: Of; name: string; mime: string; label: string | null }> {
    const f = (await tx.query("SELECT artwork_id, artist_id, contact_id, file_name, mime, label FROM record_files WHERE id = $1", [id])).rows[0];
    if (!f) throw NOT_FOUND;
    const kind = RECORD_KINDS.find((k) => f[RECORDS[k].column])!;
    return { of: { kind, id: f[RECORDS[kind].column] }, name: f.file_name, mime: f.mime, label: f.label };
  }

  /** The person may see this record's files. */
  private async allowed(tx: Tx, { kind, id }: Of): Promise<{ archived: boolean }> {
    await requirePermission(tx, RECORDS[kind].needs);
    const { rows } =
      kind === "contact"
        ? await tx.query(`SELECT false AS archived FROM contacts c WHERE c.id = $1 AND ${VISIBLE("$2")}`, [id, await ownOnly(tx, "crm.contact.read")])
        : await tx.query(kind === "artwork" ? "SELECT status = 'archived' AS archived FROM artworks WHERE id = $1" : "SELECT false AS archived FROM artists WHERE id = $1", [id]);
    if (!rows[0]) throw NOT_FOUND;
    return rows[0];
  }

  /** And may change them: not on an archived work, or for someone who took their details back. */
  private async open(tx: Tx, of: Of) {
    const { archived } = await this.allowed(tx, of);
    if (archived) throw new Problem(409, "archived", "This work is archived", "Restore it first");
    if (of.kind === "contact") await checkContact(tx, of.id);
  }
}
