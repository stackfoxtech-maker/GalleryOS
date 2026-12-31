import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { onDomain, type DocumentKind } from "../platform/rules.js";
import { dropDocument, storeDocument } from "./verification.service.js";

const NOT_FOUND = new Problem(404, "not_found", "Not found");

interface Target {
  id: string;
  name: string;
  city: string | null;
  website: string | null;
  address: string | null;
  state: "free" | "contest" | "taken";
  disputed: boolean;
}

/**
 * S-PUB-20: a gallery with an account asks for the listing the platform made about it. Staff decide every claim.
 * shortcut: control is shown by signing in with an address on the listing's website, or by documents; add a code to the
 * listed phone number when an SMS provider is chosen.
 */
@Injectable()
export class ClaimService {
  constructor(private readonly db: Db) {}

  get(actor: Actor, slug: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      const listing = await this.target(tx, slug);
      const claim = (await tx.query("SELECT id, status, domain_proof, note, answer, submitted_at FROM listing_claims WHERE profile_id = $1 ORDER BY id DESC LIMIT 1", [listing.id])).rows[0] ?? null;
      const documents = claim ? (await tx.query("SELECT id, kind, file_name FROM verification_documents WHERE claim_id = $1 ORDER BY id", [claim.id])).rows : [];
      const { email } = (await tx.query("SELECT app_user_email() AS email")).rows[0];
      return { listing, claim, documents, email, domain_proof: onDomain(email, listing.website), blocked: await this.blocked(tx, listing.id) };
    });
  }

  addDocument(actor: Actor, slug: string, kind: DocumentKind, fileName: string, data: Buffer) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      return storeDocument(tx, actor.tenantId!, { claim_id: await this.editable(tx, await this.target(tx, slug)) }, kind, fileName, data);
    });
  }

  removeDocument(actor: Actor, slug: string, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      return dropDocument(tx, { claim_id: await this.editable(tx, await this.target(tx, slug)) }, id);
    });
  }

  submit(actor: Actor, slug: string, note: string | null) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      const listing = await this.target(tx, slug);
      const id = await this.editable(tx, listing);
      const { email } = (await tx.query("SELECT app_user_email() AS email")).rows[0];
      const proof = onDomain(email, listing.website);
      const { n } = (await tx.query("SELECT count(*)::int AS n FROM verification_documents WHERE claim_id = $1", [id])).rows[0];
      if (!proof && !n) throw new Problem(422, "not_ready", "The claim cannot be sent yet", "Add a document that shows the gallery is yours");
      await tx.query("UPDATE listing_claims SET status = 'waiting', note = $2, submitted_at = now(), claimant_id = app_user(), claimant_email = $3, domain_proof = $4 WHERE id = $1", [id, note, email, proof]);
      await audit(tx, "claim.submit", "listing_claim", id, { listing: listing.name, domain_proof: proof });
      return { id, disputed: (await this.target(tx, slug)).disputed };
    });
  }

  withdraw(actor: Actor, slug: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "settings.org.write");
      const { rows } = await tx.query("UPDATE listing_claims SET status = 'withdrawn' WHERE profile_id = $1 AND status IN ('draft','waiting','more_info') RETURNING id", [(await this.target(tx, slug)).id]);
      if (!rows[0]) throw new Problem(409, "wrong_state", "There is no open claim to withdraw");
      await tx.query("DELETE FROM verification_documents WHERE claim_id = $1", [rows[0].id]);
      await audit(tx, "claim.withdraw", "listing_claim", rows[0].id);
      return { id: rows[0].id };
    });
  }

  requestRemoval(slug: string, email: string | null, reason: string | null) {
    return this.db.tx({}, async (tx) => {
      const { found } = (await tx.query("SELECT request_removal($1, $2, $3) AS found", [slug, email, reason])).rows[0];
      if (!found) throw NOT_FOUND;
      return { received: true };
    });
  }

  private async target(tx: Tx, slug: string): Promise<Target> {
    const { rows } = await tx.query<Target>("SELECT * FROM claim_target($1)", [slug]);
    if (!rows[0]) throw NOT_FOUND;
    return rows[0];
  }

  /** Why this gallery cannot claim the listing, if so. */
  private async blocked(tx: Tx, profileId: string): Promise<"yours" | "own_page" | null> {
    const own = (await tx.query("SELECT id, state FROM gallery_profiles WHERE tenant_id = app_tenant()")).rows[0];
    if (own?.id === profileId) return "yours";
    return own && own.state !== "draft" ? "own_page" : null;
  }

  /** The claim that may still be changed; the first document or sending starts one. */
  private async editable(tx: Tx, listing: Target): Promise<string> {
    const open = (await tx.query("SELECT id, status FROM listing_claims WHERE profile_id = $1 AND status IN ('draft','waiting','more_info') FOR UPDATE", [listing.id])).rows[0];
    if (open?.status === "waiting") throw new Problem(409, "in_review", "The claim is being checked", "Wait for the answer before changing it");
    if (listing.state === "taken") throw new Problem(409, "taken", "Another gallery runs this page", "Write to us if it should be yours");
    if (await this.blocked(tx, listing.id)) throw new Problem(409, "own_page", "Your gallery already has a public page", "Ask us to remove this listing instead");
    if (open) return open.id;
    const { n } = (await tx.query("SELECT count(*)::int AS n FROM listing_claims WHERE status IN ('draft','waiting','more_info')")).rows[0];
    if (n >= 3) throw new Problem(409, "too_many_claims", "Your gallery has 3 open claims", "Withdraw one first");
    const id = uuidv7();
    await tx.query("INSERT INTO listing_claims (id, tenant_id, profile_id, claimant_id) VALUES ($1, app_tenant(), $2, app_user())", [id, listing.id]);
    return id;
  }
}
