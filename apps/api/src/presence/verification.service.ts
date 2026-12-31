import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { seal } from "../common/secret-box.js";
import { config } from "../config.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { fileType, missingDocuments, type DocumentKind } from "../platform/rules.js";

const OPEN = "status IN ('draft','waiting','in_review','more_info')";
const LOCKED = new Problem(409, "in_review", "The documents are being checked", "Wait for the answer before changing them");

/** What a document belongs to: a verification request or a claim. */
type Owner = { request_id: string } | { claim_id: string };

/** Seals a document for the people who check galleries; nobody else can open it again. */
export async function storeDocument(tx: Tx, tenantId: string, owner: Owner, kind: DocumentKind, fileName: string, data: Buffer) {
  const mime = fileType(data);
  if (!mime) throw new Problem(400, "invalid_file", "The file must be a PDF, JPEG or PNG");
  const [column, value] = Object.entries(owner)[0]!;
  const { rows } = await tx.query(`SELECT count(*)::int AS n FROM verification_documents WHERE ${column} = $1`, [value]);
  if (rows[0].n >= 10) throw new Problem(409, "too_many_files", "A request holds up to 10 documents", "Remove one first");
  const id = uuidv7();
  await tx.query(
    `INSERT INTO verification_documents (id, tenant_id, ${column}, kind, file_name, mime, sha256, data_enc, uploaded_by) VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, app_user())`,
    [id, value, kind, fileName, mime, createHash("sha256").update(data).digest(), seal(config.fieldKey, tenantId, data)],
  );
  await audit(tx, "verification.document", "verification_document", id, { kind, file_name: fileName });
  return { id };
}

export async function dropDocument(tx: Tx, owner: Owner, id: string) {
  const [column, value] = Object.entries(owner)[0]!;
  const { rowCount } = await tx.query(`DELETE FROM verification_documents WHERE id = $1 AND ${column} = $2`, [id, value]);
  if (!rowCount) throw new Problem(404, "not_found", "Not found");
  await audit(tx, "verification.document_removed", "verification_document", id);
  return { id };
}

/** §11.2: a gallery sends its business documents to earn the verified badge (level 2) or trusted seller (level 3). */
@Injectable()
export class VerificationService {
  constructor(private readonly db: Db) {}

  get(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      const level = await this.level(tx);
      const request = (await tx.query("SELECT id, level, status, note, answer, submitted_at, decided_at FROM verification_requests ORDER BY id DESC LIMIT 1")).rows[0] ?? null;
      const documents = request ? (await tx.query("SELECT id, kind, file_name, created_at FROM verification_documents WHERE request_id = $1 ORDER BY id", [request.id])).rows : [];
      const next = request && !["approved", "rejected", "expired"].includes(request.status) ? request.level : level < 2 ? 2 : 3;
      return { level, next, request, documents, missing: missingDocuments(next, request?.level === next ? documents.map((d) => d.kind) : []) };
    });
  }

  addDocument(actor: Actor, kind: DocumentKind, fileName: string, data: Buffer) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      return storeDocument(tx, actor.tenantId!, { request_id: await this.editable(tx) }, kind, fileName, data);
    });
  }

  removeDocument(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      const request = await this.editable(tx);
      return dropDocument(tx, { request_id: request }, id);
    });
  }

  submit(actor: Actor, note: string | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      const id = await this.editable(tx);
      const { level } = (await tx.query("SELECT level FROM verification_requests WHERE id = $1", [id])).rows[0];
      const kinds = (await tx.query("SELECT DISTINCT kind FROM verification_documents WHERE request_id = $1", [id])).rows.map((r) => r.kind);
      const missing = missingDocuments(level, kinds);
      const business = (await tx.query("SELECT legal_name FROM tenants WHERE id = app_tenant()")).rows[0];
      if (!business.legal_name) missing.unshift("the legal name in Settings");
      if (missing.length) throw new Problem(422, "not_ready", "The request cannot be sent yet", `Add ${missing.join(", ")}`);
      await tx.query("UPDATE verification_requests SET status = 'waiting', note = $2, submitted_at = now() WHERE id = $1", [id, note]);
      await audit(tx, "verification.submit", "verification_request", id, { level });
      return { id };
    });
  }

  private async level(tx: Tx): Promise<number> {
    return (await tx.query("SELECT verification_level AS level FROM gallery_profiles WHERE tenant_id = app_tenant()")).rows[0]?.level ?? 0;
  }

  /** The request that may still be changed; the first document starts one. */
  private async editable(tx: Tx): Promise<string> {
    const open = (await tx.query(`SELECT id, status FROM verification_requests WHERE ${OPEN} FOR UPDATE`)).rows[0];
    if (open) {
      if (!["draft", "more_info"].includes(open.status)) throw LOCKED;
      return open.id;
    }
    const profile = (await tx.query("SELECT verification_level AS level FROM gallery_profiles WHERE tenant_id = app_tenant()")).rows[0];
    if (!profile) throw new Problem(409, "no_profile", "Fill in your public profile first");
    if (profile.level >= 3) throw new Problem(409, "verified", "The gallery already has the highest level");
    const id = uuidv7();
    await tx.query("INSERT INTO verification_requests (id, tenant_id, level) VALUES ($1, app_tenant(), $2)", [id, profile.level < 2 ? 2 : 3]);
    return id;
  }
}
