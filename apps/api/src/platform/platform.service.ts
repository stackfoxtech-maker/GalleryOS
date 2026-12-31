import { Injectable } from "@nestjs/common";
import { requireFresh } from "../auth/fresh.js";
import { Problem } from "../common/problem.js";
import { openBytes } from "../common/secret-box.js";
import { config } from "../config.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type StaffRole, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { galleryPage } from "../presence/public.service.js";
import { withPending } from "../presence/profile.service.js";
import { CHECKS, RULE_VERSION, type Subject } from "./rules.js";

const ANY: readonly StaffRole[] = ["PSA", "VER", "TNS", "SUP", "PCUR", "PFIN"];
const REVIEWERS: readonly StaffRole[] = ["VER", "PSA"];
const NOT_FOUND = new Problem(404, "not_found", "Not found");
const PAGE = 50;
/** shortcut: chosen here, no rule in the bible; a lawyer should confirm how long proof of a check must be kept. */
export const KEEP_DAYS = { approved: 3 * 365, rejected: 90 };

export interface Decision {
  outcome: "approved" | "more_info" | "rejected";
  checks: string[];
  note: string | null;
}

/** Approval needs every check of the list; saying no needs a reason the gallery can act on. */
export function checked(subject: Subject, d: Decision) {
  const all = Object.keys(CHECKS[subject]);
  if (d.checks.some((c) => !all.includes(c))) throw new Problem(400, "invalid_request", "The request is not valid", "checks holds an unknown check");
  if (d.outcome === "approved" && d.checks.length < all.length) throw new Problem(422, "checks_missing", "Tick every check before approving");
  if (d.outcome !== "approved" && !d.note) throw new Problem(422, "reason_missing", "Write what the gallery should do");
}

/** Nobody reviews a gallery they work for. */
export async function refuseOwn(tx: Tx, tenantId: string) {
  const { rowCount } = await tx.query("SELECT 1 FROM memberships WHERE tenant_id = $1 AND user_id = app_user() AND status <> 'ended'", [tenantId]);
  if (rowCount) throw new Problem(409, "own_gallery", "You work for this gallery", "Someone else has to decide");
}

/** Keeps a decision with its reviewer, evidence and rule version (§11.2). */
export async function record(tx: Tx, r: { tenantId: string; requestId: string | null; subject: Subject; outcome: string; checks: string[]; evidence: unknown; note: string | null }) {
  await tx.query(
    `INSERT INTO verification_decisions (id, tenant_id, request_id, subject, outcome, reviewer_id, checks, evidence, note, rule_version)
     VALUES ($1, $2, $3, $4, $5, app_user(), $6, $7, $8, $9)`,
    [uuidv7(), r.tenantId, r.requestId, r.subject, r.outcome, r.checks, JSON.stringify(r.evidence), r.note, RULE_VERSION],
  );
  await audit(tx, `verification.${r.outcome}`, "tenant", r.tenantId, { subject: r.subject, reason: r.note });
}

/** S-ADM-01 galleries and health, S-ADM-02 the review queue. */
@Injectable()
export class PlatformService {
  constructor(private readonly db: Db) {}

  me(actor: Actor) {
    return this.db.platform(actor, ANY, async (tx, roles) => ({
      name: (await tx.query("SELECT platform_name() AS name")).rows[0].name,
      roles,
      waiting: (await tx.query("SELECT (SELECT count(*) FROM gallery_profiles WHERE submitted_at IS NOT NULL) + (SELECT count(*) FROM verification_requests WHERE status IN ('waiting','in_review')) AS n")).rows[0].n,
      moderation: (await tx.query("SELECT count(*) AS n FROM moderation_cases WHERE status IN ('open','appealed')")).rows[0].n,
      grievances: (await tx.query("SELECT count(*) AS n FROM grievances WHERE status <> 'resolved'")).rows[0].n,
      claims: (await tx.query("SELECT (SELECT count(*) FROM listing_claims WHERE status = 'waiting') + (SELECT count(*) FROM removal_requests WHERE closed_at IS NULL) AS n")).rows[0].n,
    }));
  }

  galleries(actor: Actor, filter: { q: string | null; status: string | null; page: number }) {
    return this.db.platform(actor, ["PSA", "SUP", "PFIN"], async (tx) => {
      const { rows } = await tx.query("SELECT * FROM platform_galleries(NULL, $1, $2, $3, $4)", [filter.q, filter.status, PAGE + 1, (filter.page - 1) * PAGE]);
      const totals = (await tx.query("SELECT status, count(*)::int AS n FROM tenants GROUP BY status ORDER BY status")).rows;
      return { galleries: rows.slice(0, PAGE), more: rows.length > PAGE, totals };
    });
  }

  gallery(actor: Actor, id: string) {
    return this.db.platform(actor, ["PSA", "SUP", "PFIN", "VER", "TNS"], async (tx) => {
      const gallery = (await tx.query("SELECT * FROM platform_galleries($1)", [id])).rows[0];
      if (!gallery) throw NOT_FOUND;
      const owners = (await tx.query("SELECT * FROM platform_owners($1)", [id])).rows;
      const history = (await tx.query("SELECT l.action, l.at, l.diff->>'reason' AS reason, platform_name(l.actor_id) AS by FROM audit_log l WHERE l.tenant_id IS NULL AND l.entity = 'tenant' AND l.entity_id = $1 ORDER BY l.at DESC LIMIT 50", [id])).rows;
      return { ...gallery, owners, history };
    });
  }

  /** "Suspend and restore with reason and notice": the gallery's people can only look, its pages go, and its owners are emailed. */
  setSuspended(actor: Actor, id: string, suspend: boolean, reason: string) {
    requireFresh(actor);
    return this.db.platform(actor, ["PSA"], async (tx) => {
      const { rowCount } = await tx.query(
        suspend
          ? "UPDATE tenants SET suspended_from = status, status = 'suspended', status_reason = $2 WHERE id = $1 AND status NOT IN ('suspended','closed')"
          : "UPDATE tenants SET status = coalesce(suspended_from, 'active'), suspended_from = NULL, status_reason = $2 WHERE id = $1 AND status = 'suspended'",
        [id, reason],
      );
      if (!rowCount) throw new Problem(409, "wrong_state", suspend ? "This gallery cannot be suspended now" : "This gallery is not suspended");
      await audit(tx, suspend ? "tenant.suspend" : "tenant.restore", "tenant", id, { reason });
      await emit(tx, "tenant.status", id, {}, id);
      return { id };
    });
  }

  /** Everything that waits for a reviewer, oldest first. */
  queue(actor: Actor) {
    return this.db.platform(actor, REVIEWERS, async (tx) => {
      const listings = (
        await tx.query("SELECT id, name, city, state = 'published' AS change, submitted_at AS since FROM gallery_profiles WHERE submitted_at IS NOT NULL AND state <> 'suspended' ORDER BY submitted_at LIMIT 200")
      ).rows;
      const requests = (
        await tx.query(
          `SELECT v.id, t.name, v.level, v.status, v.submitted_at AS since, v.first_approver IS NOT NULL AS second_needed, platform_name(v.reviewer_id) AS reviewer
             FROM verification_requests v JOIN tenants t ON t.id = v.tenant_id WHERE v.status IN ('waiting','in_review') ORDER BY v.submitted_at LIMIT 200`,
        )
      ).rows;
      return { listings, requests };
    });
  }

  listing(actor: Actor, id: string) {
    return this.db.platform(actor, REVIEWERS, async (tx) => {
      const p = (await tx.query("SELECT * FROM gallery_profiles WHERE id = $1 AND tenant_id IS NOT NULL", [id])).rows[0];
      if (!p) throw NOT_FOUND;
      return {
        id: p.id,
        tenant_id: p.tenant_id,
        state: p.state,
        waiting: p.submitted_at !== null,
        version: p.version,
        // The page as it would be: staff see no works here, those are the gallery's records.
        proposed: await galleryPage(tx, p.tenant_id, { ...withPending(p), languages: [], highlights: [] }),
        current: p.state === "published" ? { name: p.name, city: p.city, places: p.places } : null,
        business: (await tx.query("SELECT platform_business($1) AS b", [p.tenant_id])).rows[0].b,
        history: await this.history(tx, p.tenant_id),
        checks: CHECKS.listing,
      };
    });
  }

  /** `version` is the listing the reviewer looked at: an edit since then must be looked at again. */
  decideListing(actor: Actor, id: string, version: number, d: Decision) {
    requireFresh(actor);
    checked("listing", d);
    return this.db.platform(actor, REVIEWERS, async (tx) => {
      const p = (await tx.query("SELECT * FROM gallery_profiles WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!p?.tenant_id) throw NOT_FOUND;
      if (!p.submitted_at || p.state === "suspended") throw new Problem(409, "wrong_state", "This listing is not waiting for a review");
      if (p.version !== version) throw new Problem(409, "stale_version", "The gallery changed the listing since you opened it", "Reload and look again");
      await refuseOwn(tx, p.tenant_id);
      const next = withPending(p);
      if (d.outcome === "approved") {
        await tx.query(
          `UPDATE gallery_profiles SET state = 'published', published_at = coalesce(published_at, now()), name = $2, city = $3, places = $4, pending = NULL, submitted_at = NULL,
                  review_note = NULL, verification_level = greatest(verification_level, 1), version = version + 1, updated_at = now() WHERE id = $1`,
          [id, next.name, next.city, JSON.stringify(next.places)],
        );
      } else {
        // A new listing goes back to a draft; a change to a public one is dropped and the old version stays.
        await tx.query(
          `UPDATE gallery_profiles SET state = CASE state WHEN 'pending_review' THEN 'draft' ELSE state END, places = $3,
                  pending = NULL, submitted_at = NULL, review_note = $2, version = version + 1, updated_at = now() WHERE id = $1`,
          [id, d.note, JSON.stringify(p.pending ? (p.places as { address: string | null }[]).filter((l) => l.address) : p.places)],
        );
      }
      await record(tx, { tenantId: p.tenant_id, requestId: null, subject: "listing", ...d, evidence: { name: next.name, city: next.city, places: next.places, version } });
      await emit(tx, "profile.decided", id, {}, p.tenant_id);
      return { id };
    });
  }

  request(actor: Actor, id: string) {
    return this.db.platform(actor, REVIEWERS, async (tx) => {
      const v = (await tx.query("SELECT v.*, t.name, platform_name(v.reviewer_id) AS reviewer, platform_name(v.first_approver) AS first_by, v.first_approver = app_user() AS first_is_me FROM verification_requests v JOIN tenants t ON t.id = v.tenant_id WHERE v.id = $1 AND v.status <> 'draft'", [id])).rows[0];
      if (!v) throw NOT_FOUND;
      const documents = (await tx.query("SELECT id, kind, file_name, created_at, data_enc IS NOT NULL AS kept FROM verification_documents WHERE request_id = $1 ORDER BY id", [id])).rows;
      return {
        id, tenant_id: v.tenant_id, name: v.name, level: v.level, status: v.status, note: v.note, answer: v.answer, submitted_at: v.submitted_at, reviewer: v.reviewer, first_by: v.first_by, first_is_me: v.first_is_me ?? false,
        documents,
        business: (await tx.query("SELECT platform_business($1) AS b", [v.tenant_id])).rows[0].b,
        history: await this.history(tx, v.tenant_id),
        checks: CHECKS[v.level === 2 ? "level_2" : "level_3"],
      };
    });
  }

  /** Marks a request as being looked at, so two reviewers do not do the same work. */
  take(actor: Actor, id: string) {
    return this.db.platform(actor, REVIEWERS, async (tx) => {
      const { rowCount } = await tx.query("UPDATE verification_requests SET status = 'in_review', reviewer_id = app_user() WHERE id = $1 AND status IN ('waiting','in_review')", [id]);
      if (!rowCount) throw new Problem(409, "wrong_state", "This request is not waiting for a review");
      return { id };
    });
  }

  decideRequest(actor: Actor, id: string, d: Decision) {
    requireFresh(actor);
    return this.db.platform(actor, REVIEWERS, async (tx) => {
      const v = (await tx.query("SELECT * FROM verification_requests WHERE id = $1 FOR UPDATE", [id])).rows[0];
      if (!v) throw NOT_FOUND;
      if (!["waiting", "in_review"].includes(v.status)) throw new Problem(409, "wrong_state", "This request is not waiting for a review");
      await refuseOwn(tx, v.tenant_id);
      const subject: Subject = v.level === 2 ? "level_2" : "level_3";
      checked(subject, d);
      const first = d.outcome === "approved" && v.level === 3 && !v.first_approver;
      if (d.outcome === "approved" && v.first_approver === actor.userId) throw new Problem(409, "second_person", "A second person has to approve this level");
      if (first) {
        await tx.query("UPDATE verification_requests SET first_approver = app_user(), reviewer_id = NULL, status = 'waiting' WHERE id = $1", [id]);
      } else {
        await tx.query("UPDATE verification_requests SET status = $2, answer = $3, reviewer_id = app_user(), first_approver = CASE WHEN $2 = 'approved' THEN first_approver END, decided_at = now() WHERE id = $1", [id, d.outcome, d.note]);
        if (d.outcome === "approved") await tx.query("UPDATE gallery_profiles SET verification_level = greatest(verification_level, $2), updated_at = now() WHERE tenant_id = $1", [v.tenant_id, v.level]);
        if (d.outcome !== "more_info") await tx.query("UPDATE verification_documents SET delete_after = current_date + $2::int WHERE request_id = $1", [id, KEEP_DAYS[d.outcome]]);
        await emit(tx, "verification.decided", id, {}, v.tenant_id);
      }
      const evidence = (await tx.query("SELECT id, kind, encode(sha256, 'hex') AS sha256 FROM verification_documents WHERE request_id = $1 ORDER BY id", [id])).rows;
      await record(tx, { tenantId: v.tenant_id, requestId: id, subject, ...d, outcome: first ? "first_approval" : d.outcome, evidence });
      return { id, second_needed: first };
    });
  }

  /** §6.8: opening an identity document needs a fresh sign-in, and each opening is logged. */
  document(actor: Actor, id: string) {
    requireFresh(actor);
    return this.db.platform(actor, REVIEWERS, async (tx) => {
      const doc = (await tx.query("SELECT tenant_id, file_name, mime, data_enc FROM verification_documents WHERE id = $1", [id])).rows[0];
      if (!doc?.data_enc) throw NOT_FOUND;
      await audit(tx, "verification.document_opened", "verification_document", id);
      return { mime: doc.mime as string, data: openBytes(config.fieldKey, doc.tenant_id, doc.data_enc) };
    });
  }

  private async history(tx: Tx, tenantId: string) {
    return (await tx.query("SELECT subject, outcome, note, rule_version, at, platform_name(reviewer_id) AS by FROM verification_decisions WHERE tenant_id = $1 ORDER BY at DESC LIMIT 20", [tenantId])).rows;
  }
}
