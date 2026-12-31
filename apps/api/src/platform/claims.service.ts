import { Injectable } from "@nestjs/common";
import { slugify, withSuffix } from "../account/slug.js";
import { requireFresh } from "../auth/fresh.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type StaffRole, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { checked, KEEP_DAYS, record, refuseOwn } from "./platform.service.js";
import { CHECKS } from "./rules.js";

const STAFF: readonly StaffRole[] = ["VER", "TNS", "PSA"];
const NOT_FOUND = new Problem(404, "not_found", "Not found");
/** S-ADM-03 "reversed within the appeal window". shortcut: the bible gives no length; confirm 30 days with the leads. */
const APPEAL = "30 days";

/** §9.3: an unclaimed listing holds public business facts only. */
export interface Facts {
  name: string;
  city: string;
  address: string | null;
  website: string | null;
}

const REFUSED: Record<string, Problem> = {
  listing_not_free: new Problem(409, "listing_not_free", "This listing is not free", "Reverse the earlier transfer first"),
  has_own_page: new Problem(409, "has_own_page", "This gallery has a public page of its own", "Remove this listing instead, or ask the gallery to take its page down"),
  not_reversible: new Problem(409, "not_reversible", "This transfer cannot be reversed any more"),
};
const refusal = (e: unknown): never => {
  const { code, message } = e as { code?: string; message: string };
  throw (code === "23514" && REFUSED[message]) || e;
};

/** S-ADM-03: who a listing belongs to, and the listings the platform itself makes. */
@Injectable()
export class ClaimsAdminService {
  constructor(private readonly db: Db) {}

  /** Listings with something to decide, oldest first, and the transfers that can still be reversed. */
  list(actor: Actor) {
    return this.db.platform(actor, STAFF, async (tx) => {
      const open = (
        await tx.query(
          `SELECT p.id, p.name, p.city, p.state, c.claims, c.waiting, r.removals, least(c.since, r.since) AS since, c.claims + (p.state <> 'unclaimed')::int > 1 AS disputed
             FROM gallery_profiles p
             CROSS JOIN LATERAL (SELECT count(*)::int AS claims, count(*) FILTER (WHERE status = 'waiting')::int AS waiting, min(submitted_at) AS since FROM listing_claims WHERE profile_id = p.id AND status IN ('waiting','more_info')) c
             CROSS JOIN LATERAL (SELECT count(*)::int AS removals, min(created_at) AS since FROM removal_requests WHERE profile_id = p.id AND closed_at IS NULL) r
            WHERE p.id IN (SELECT profile_id FROM listing_claims WHERE status IN ('waiting','more_info') UNION SELECT profile_id FROM removal_requests WHERE closed_at IS NULL)
            ORDER BY since LIMIT 200`,
        )
      ).rows;
      const recent = (
        await tx.query(
          "SELECT p.id, p.name, t.name AS gallery, c.decided_at, c.reversible_until FROM listing_claims c JOIN gallery_profiles p ON p.id = c.profile_id JOIN tenants t ON t.id = c.tenant_id WHERE c.status = 'approved' AND c.reversible_until > now() ORDER BY c.decided_at DESC LIMIT 100",
        )
      ).rows;
      const unclaimed = (await tx.query("SELECT count(*)::int AS n FROM gallery_profiles WHERE state = 'unclaimed' AND removed_at IS NULL")).rows[0].n;
      return { open, recent, unclaimed };
    });
  }

  /** One listing with every claim on it side by side. */
  get(actor: Actor, id: string) {
    return this.db.platform(actor, STAFF, async (tx) => {
      const p = (await tx.query("SELECT id, slug, name, city, website, places->0->>'address' AS address, state, removed_at FROM gallery_profiles WHERE id = $1", [id])).rows[0];
      if (!p) throw NOT_FOUND;
      const claims = (
        await tx.query(
          `SELECT c.id, c.tenant_id, t.name AS gallery, t.created_at AS account_since, c.claimant_email, c.domain_proof, c.status, c.note, c.answer, c.submitted_at, c.decided_at, platform_name(c.reviewer_id) AS reviewer,
                  CASE WHEN c.status = 'approved' AND c.reversible_until > now() THEN c.reversible_until END AS reversible_until, platform_business(c.tenant_id) AS business,
                  (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'file_name', d.file_name, 'kept', d.data_enc IS NOT NULL) ORDER BY d.id), '[]') FROM verification_documents d WHERE d.claim_id = c.id) AS documents
             FROM listing_claims c JOIN tenants t ON t.id = c.tenant_id WHERE c.profile_id = $1 AND c.status NOT IN ('draft','withdrawn') ORDER BY c.submitted_at`,
          [id],
        )
      ).rows;
      const removals = (await tx.query("SELECT email, reason, created_at, closed_at FROM removal_requests WHERE profile_id = $1 ORDER BY created_at", [id])).rows;
      const notes = (await tx.query("SELECT body, at, platform_name(author_id) AS by FROM listing_notes WHERE profile_id = $1 ORDER BY at", [id])).rows;
      return { ...p, claims, removals, notes, checks: CHECKS.claim };
    });
  }

  note(actor: Actor, id: string, body: string) {
    return this.db.platform(actor, STAFF, async (tx) => {
      const { rowCount } = await tx.query("INSERT INTO listing_notes (profile_id, body) SELECT id, $2 FROM gallery_profiles WHERE id = $1", [id, body]);
      if (!rowCount) throw NOT_FOUND;
      return { id };
    });
  }

  /** "Transfer, split, reject": a transfer turns down the other open claims, and a split gives this claim a listing of its own. */
  decide(actor: Actor, claimId: string, d: { outcome: "approved" | "more_info" | "rejected" | "split"; checks: string[]; note: string | null }, facts: Facts | null) {
    requireFresh(actor);
    if (d.outcome !== "split") checked("claim", { ...d, outcome: d.outcome });
    return this.db.platform(actor, STAFF, async (tx) => {
      const c = await this.claim(tx, claimId);
      if (!["waiting", "more_info"].includes(c.status)) throw new Problem(409, "wrong_state", "This claim is not open");
      await refuseOwn(tx, c.tenant_id);
      if (d.outcome === "approved") {
        await tx.query("SELECT take_over_listing($1, $2::interval)", [claimId, APPEAL]).catch(refusal);
        await this.answer(tx, c, "approved", d.checks, d.note);
        const others = (await tx.query("SELECT * FROM listing_claims WHERE profile_id = $1 AND status IN ('waiting','more_info') FOR UPDATE", [c.profile_id])).rows;
        for (const o of others) await this.answer(tx, o, "rejected", [], "We found that the listing belongs to another gallery. You can send a new claim with more proof within 30 days.");
        await tx.query("UPDATE removal_requests SET closed_at = now() WHERE profile_id = $1 AND closed_at IS NULL", [c.profile_id]);
      } else if (d.outcome === "split") {
        const { id } = await this.insertListing(tx, facts!);
        await tx.query("UPDATE listing_claims SET profile_id = $2 WHERE id = $1", [claimId, id]);
        await record(tx, { tenantId: c.tenant_id, requestId: null, subject: "claim", outcome: "split", checks: [], evidence: { from: c.profile_id, to: id }, note: d.note });
        return { listing: id };
      } else await this.answer(tx, c, d.outcome, d.checks, d.note);
      return { listing: c.profile_id };
    });
  }

  reverse(actor: Actor, claimId: string, note: string) {
    requireFresh(actor);
    return this.db.platform(actor, STAFF, async (tx) => {
      const c = await this.claim(tx, claimId);
      await refuseOwn(tx, c.tenant_id);
      await tx.query("SELECT give_back_listing($1)", [claimId]).catch(refusal);
      await this.answer(tx, c, "reversed", [], note);
      return { listing: c.profile_id };
    });
  }

  /** Off the network for good. Only a listing nobody runs: a gallery's own page is suspended instead. */
  remove(actor: Actor, id: string, reason: string) {
    requireFresh(actor);
    return this.db.platform(actor, STAFF, async (tx) => {
      const { rowCount } = await tx.query("UPDATE gallery_profiles SET removed_at = now(), updated_at = now() WHERE id = $1 AND state = 'unclaimed' AND removed_at IS NULL", [id]);
      if (!rowCount) throw new Problem(409, "wrong_state", "Only an unclaimed listing can be removed");
      const open = (await tx.query("SELECT * FROM listing_claims WHERE profile_id = $1 AND status IN ('waiting','more_info') FOR UPDATE", [id])).rows;
      for (const c of open) await this.answer(tx, c, "rejected", [], "The listing was removed. You can publish a page of your own instead.");
      await tx.query("UPDATE removal_requests SET closed_at = now() WHERE profile_id = $1 AND closed_at IS NULL", [id]);
      await tx.query("INSERT INTO listing_notes (profile_id, body) VALUES ($1, $2)", [id, `Removed: ${reason}`]);
      await audit(tx, "listing.remove", "gallery_profile", id, { reason });
      return { id };
    });
  }

  create(actor: Actor, facts: Facts) {
    return this.db.platform(actor, STAFF, async (tx) => {
      const listing = await this.insertListing(tx, facts);
      await audit(tx, "listing.create", "gallery_profile", listing.id, { ...facts });
      return listing;
    });
  }

  private async claim(tx: Tx, id: string) {
    const c = (await tx.query("SELECT * FROM listing_claims WHERE id = $1 AND status <> 'draft' FOR UPDATE", [id])).rows[0];
    if (!c) throw NOT_FOUND;
    return c;
  }

  /** Tells the gallery, keeps the decision with its evidence, and starts the clock on the documents. */
  private async answer(tx: Tx, c: { id: string; tenant_id: string; profile_id: string; claimant_email: string | null; domain_proof: boolean }, outcome: "approved" | "more_info" | "rejected" | "reversed", checks: string[], note: string | null) {
    await tx.query("UPDATE listing_claims SET status = $2, answer = $3, reviewer_id = app_user(), decided_at = now() WHERE id = $1", [c.id, outcome, note]);
    const documents = (await tx.query("SELECT id, kind, encode(sha256, 'hex') AS sha256 FROM verification_documents WHERE claim_id = $1 ORDER BY id", [c.id])).rows;
    if (outcome !== "more_info") await tx.query("UPDATE verification_documents SET delete_after = current_date + $2::int WHERE claim_id = $1", [c.id, KEEP_DAYS[outcome === "approved" ? "approved" : "rejected"]]);
    await record(tx, { tenantId: c.tenant_id, requestId: null, subject: "claim", outcome, checks, evidence: { listing: c.profile_id, claim: c.id, email: c.claimant_email, domain_proof: c.domain_proof, documents }, note });
    await emit(tx, "claim.decided", c.id, {}, c.tenant_id);
  }

  private async insertListing(tx: Tx, f: Facts) {
    const twin = (await tx.query("SELECT name, removed_at IS NOT NULL AS removed FROM gallery_profiles WHERE lower(name) = lower($1) AND lower(city) = lower($2) LIMIT 1", [f.name, f.city])).rows[0];
    if (twin) throw new Problem(409, "exists", twin.removed ? "This listing was removed before" : "This gallery is listed already", twin.removed ? "The gallery asked not to be listed" : undefined);
    const id = uuidv7();
    const place = { id: uuidv7(), name: null, address: f.address, city: f.city, timezone: "Asia/Kolkata", hours: {}, closed: [], access: [] };
    let slug = slugify(`${f.name} ${f.city}`);
    for (let attempt = 0; ; attempt++, slug = withSuffix(slugify(f.name))) {
      const { rowCount } = await tx.query("INSERT INTO gallery_profiles (id, slug, name, city, website, places, state) VALUES ($1, $2, $3, $4, $5, $6, 'unclaimed') ON CONFLICT (slug) DO NOTHING", [id, slug, f.name, f.city, f.website, JSON.stringify([place])]);
      if (rowCount) return { id, slug };
      if (attempt === 4) throw new Error(`no free address for ${slug}`);
    }
  }
}
