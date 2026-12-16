import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { sdmLayout, tagKeys } from "./sdm.js";

interface Row {
  id: string;
  code: string;
  uid: string;
  status: "active" | "retired";
  last_counter: number;
  last_tap_at: Date | null;
  created_at: Date;
  retired_at: Date | null;
}

const COLUMNS = "id, code, uid, status, last_counter, last_tap_at, created_at, retired_at";
const notFound = () => new Problem(404, "nfc_tag_not_found", "No such NFC tag");

/** What whoever sets up the tag needs: where e and c go in the URL, and the tag's keys. */
function setup(row: Row) {
  const keys = tagKeys(config.nfcMasterKey, row.code);
  const uid = Buffer.from(row.uid, "hex");
  return {
    ...row,
    sdm: sdmLayout(config.publicWebUrl, row.code),
    keys: {
      app_key: keys.app(uid).toString("hex").toUpperCase(),
      sdm_meta_read_key: keys.meta.toString("hex").toUpperCase(),
      sdm_file_read_key: keys.file(uid).toString("hex").toUpperCase(),
    },
  };
}

async function find(tx: Tx, where: string, values: unknown[]) {
  const { rows } = await tx.query<Row>(`SELECT ${COLUMNS} FROM nfc_tags WHERE ${where}`, values);
  return rows[0];
}

@Injectable()
export class NfcTagsService {
  constructor(private readonly db: Db) {}

  /** Registers a secure tag for a short link and returns how to set it up. Asking again returns the same. */
  register(actor: Actor, code: string, uid: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.link.write");
      const { rowCount } = await tx.query("SELECT 1 FROM short_links WHERE code = $1", [code]);
      if (!rowCount) throw new Problem(404, "short_link_not_found", "No such short link");
      const { rows } = await tx.query<Row>(
        `INSERT INTO nfc_tags (tenant_id, code, uid, created_by) VALUES (app_tenant(), $1, $2, app_user())
         ON CONFLICT (code, uid) DO NOTHING RETURNING ${COLUMNS}`,
        [code, uid],
      );
      if (rows[0]) return { tag: setup(rows[0]), created: true };
      const existing = await find(tx, "code = $1 AND uid = $2", [code, uid]);
      if (!existing) throw new Error("nfc tag vanished during registration");
      if (existing.status === "retired") {
        throw new Problem(409, "nfc_tag_retired", "This tag was retired", "A retired tag cannot be used again; use a new tag.");
      }
      return { tag: setup(existing), created: false };
    });
  }

  list(actor: Actor, code: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.work.read");
      const { rows } = await tx.query<Row>(`SELECT ${COLUMNS} FROM nfc_tags WHERE code = $1 ORDER BY created_at`, [code]);
      return rows;
    });
  }

  /** A lost, damaged or removed tag: from now on its taps fail. It cannot be undone. */
  retire(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "inventory.link.write");
      const { rows } = await tx.query<Row>(
        `UPDATE nfc_tags SET status = 'retired', retired_at = now() WHERE id = $1 AND status = 'active'
         RETURNING ${COLUMNS}`,
        [id],
      );
      const tag = rows[0] ?? (await find(tx, "id = $1", [id]));
      if (!tag) throw notFound();
      return tag;
    });
  }
}
