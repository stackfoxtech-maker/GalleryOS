import { Injectable } from "@nestjs/common";
import { requireFresh } from "../auth/fresh.js";
import { toCsv } from "../common/csv.js";
import { Problem } from "../common/problem.js";
import { config } from "../config.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type StaffRole, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { GRIEVANCES, pageTarget, type GrievanceKind } from "./rules.js";

const STAFF: readonly StaffRole[] = ["TNS", "PSA"];
const NOT_FOUND = new Problem(404, "not_found", "Not found");
export const OUTCOMES = ["acted", "no_breach", "elsewhere", "duplicate", "withdrawn"] as const;

export interface NewGrievance {
  kind: GrievanceKind;
  source: "web" | "email" | "letter" | "authority";
  name: string;
  email: string | null;
  phone: string | null;
  url: string | null;
  body: string;
}

/** S-PUB-23 and S-ADM-05. */
@Injectable()
export class GrievancesService {
  constructor(private readonly db: Db) {}

  file(actor: Actor, g: NewGrievance) {
    return this.db.tx({ userId: actor.userId, sessionId: actor.sessionId, unfinished: true }, (tx) => this.insert(tx, g));
  }

  /** One that came by email or on paper. */
  enter(actor: Actor, g: NewGrievance) {
    return this.db.platform(actor, STAFF, async (tx) => {
      const filed = await this.insert(tx, g);
      const { id } = (await tx.query("SELECT id FROM grievances WHERE number = $1", [filed.number])).rows[0];
      await audit(tx, "grievance.enter", "grievance", id, { source: g.source });
      return { id, ...filed };
    });
  }

  private async insert(tx: Tx, g: NewGrievance): Promise<{ number: string; due_at: Date }> {
    const rule = GRIEVANCES[g.kind];
    const target = g.url ? pageTarget(g.url, config.publicWebUrl) : null;
    if (rule.page && !target) throw new Problem(422, "page_missing", "Give the address of the page", "Open it on this site and copy the address from your browser");
    const { rows } = await tx
      .query("SELECT * FROM file_grievance($1, $2, $3, $4, $5)", [JSON.stringify(g), rule.minutes, rule.reason ? (target?.type ?? null) : null, target?.key ?? null, rule.reason])
      .catch((e) => {
        if (e.code === "23514" && e.message === "too_many_grievances") throw new Problem(429, "too_many", "We have several messages from you today", "Follow them by their ticket numbers, or try again tomorrow");
        throw e;
      });
    return rows[0];
  }

  status(number: string) {
    return this.db.tx({}, async (tx) => {
      const g = (await tx.query("SELECT grievance_status($1) AS g", [number])).rows[0].g;
      if (!g) throw NOT_FOUND;
      return { ...g, kind: GRIEVANCES[g.kind as GrievanceKind].label };
    });
  }

  appeal(number: string, text: string) {
    return this.db.tx({}, async (tx) => {
      const done = (await tx.query("SELECT appeal_grievance($1, $2) AS done", [number, text])).rows[0].done;
      if (!done) throw new Problem(409, "no_appeal", "This answer cannot be appealed any more");
      return { appealed: true };
    });
  }

  // --- staff -----------------------------------------------------------------------------------------

  list(actor: Actor, open: boolean) {
    return this.db.platform(actor, STAFF, async (tx) => {
      const { rows } = await tx.query(
        `SELECT id, number, kind, name, left(body, 140) AS body, status, due_at, created_at, outcome, resolved_at, legal_hold IS NOT NULL AS held FROM grievances
          WHERE ${open ? "status <> 'resolved' ORDER BY due_at, id" : "status = 'resolved' ORDER BY coalesce(reviewed_at, resolved_at) DESC, id"} LIMIT 200`,
      );
      return rows.map(named);
    });
  }

  get(actor: Actor, id: string) {
    return this.db.platform(actor, STAFF, async (tx) => {
      const g = (
        await tx.query(
          `SELECT g.id, g.number, g.kind, g.source, g.name, g.email, g.phone, g.url, g.body, g.status, g.created_at, g.due_at, g.acknowledged_at, g.outcome, g.answer, g.resolved_at, g.appeal_text, g.appealed_at,
                  g.review, g.review_note, g.reviewed_at, g.legal_hold, g.wiped_at, g.resolved_by = app_user() AS resolved_by_me, c.id AS case_id, c.status AS case_status, c.outcome AS case_outcome
             FROM grievances g LEFT JOIN moderation_cases c ON c.id = g.case_id WHERE g.id = $1`,
          [id],
        )
      ).rows[0];
      if (!g) throw NOT_FOUND;
      const history = (await tx.query("SELECT action, at, diff->>'note' AS note, platform_name(actor_id) AS by FROM audit_log WHERE tenant_id IS NULL AND entity = 'grievance' AND entity_id = $1 ORDER BY at", [id])).rows;
      return { ...named(g), history };
    });
  }

  acknowledge(actor: Actor, id: string) {
    return this.db.platform(actor, STAFF, async (tx) => {
      const { rowCount } = await tx.query("UPDATE grievances SET status = 'acknowledged', acknowledged_by = app_user(), acknowledged_at = now() WHERE id = $1 AND status = 'received'", [id]);
      if (!rowCount) throw new Problem(409, "wrong_state", "Someone is already working on this one");
      await audit(tx, "grievance.acknowledge", "grievance", id);
      return { id };
    });
  }

  resolve(actor: Actor, id: string, outcome: (typeof OUTCOMES)[number], answer: string) {
    requireFresh(actor);
    return this.db.platform(actor, STAFF, async (tx) => {
      const g = await this.take(tx, id, ["received", "acknowledged"]);
      if (g.case_id && (await tx.query("SELECT 1 FROM moderation_cases WHERE id = $1 AND status = 'open'", [g.case_id])).rowCount) throw new Problem(409, "case_open", "Decide about the content first", "Its moderation case is still open");
      await tx.query(
        `UPDATE grievances SET status = 'resolved', outcome = $2, answer = $3, resolved_by = app_user(), resolved_at = now(),
                acknowledged_by = coalesce(acknowledged_by, app_user()), acknowledged_at = coalesce(acknowledged_at, now()) WHERE id = $1`,
        [id, outcome, answer],
      );
      await audit(tx, "grievance.resolve", "grievance", id, { outcome, note: answer });
      await emit(tx, "grievance.answered", id);
      return { id };
    });
  }

  review(actor: Actor, id: string, review: "upheld" | "changed", note: string) {
    requireFresh(actor);
    return this.db.platform(actor, STAFF, async (tx) => {
      const g = await this.take(tx, id, ["appealed"]);
      if (g.resolved_by === actor.userId) throw new Problem(409, "second_reviewer", "You gave the first answer", "Someone else has to answer the appeal");
      await tx.query("UPDATE grievances SET status = 'resolved', review = $2, review_note = $3, reviewed_by = app_user(), reviewed_at = now() WHERE id = $1", [id, review, note]);
      await audit(tx, "grievance.review", "grievance", id, { review, note });
      await emit(tx, "grievance.answered", id);
      return { id };
    });
  }

  /** Under legal hold a ticket is never wiped. An empty reason ends the hold. */
  hold(actor: Actor, id: string, reason: string | null) {
    requireFresh(actor);
    return this.db.platform(actor, STAFF, async (tx) => {
      const { rowCount } = await tx.query("UPDATE grievances SET legal_hold = $2 WHERE id = $1 AND wiped_at IS NULL", [id, reason]);
      if (!rowCount) throw NOT_FOUND;
      await audit(tx, reason ? "grievance.hold" : "grievance.release", "grievance", id, { note: reason });
      return { id };
    });
  }

  /** The register of one month, as the monthly report and an authority need it: no names and no text of the complaints. */
  register(actor: Actor, month: string) {
    requireFresh(actor);
    return this.db.platform(actor, STAFF, async (tx) => {
      const { rows } = await tx.query(
        `SELECT number, kind, source, created_at, acknowledged_at, due_at, resolved_at, outcome, appealed_at, review, reviewed_at, legal_hold,
                CASE WHEN appealed_at IS NULL THEN coalesce(resolved_at, now()) <= due_at ELSE coalesce(reviewed_at, now()) <= due_at END AS on_time
           FROM grievances WHERE created_at >= ($1 || '-01')::timestamp AT TIME ZONE 'Asia/Kolkata' AND created_at < (($1 || '-01')::timestamp + interval '1 month') AT TIME ZONE 'Asia/Kolkata' ORDER BY created_at`,
        [month],
      );
      const at = (d: Date | null) => d && d.toLocaleString("sv-SE", { timeZone: "Asia/Kolkata" });
      await audit(tx, "grievance.register", "platform_staff", actor.userId!, { month, rows: rows.length });
      return toCsv([
        ["Ticket", "About", "Came by", "Received (IST)", "Acknowledged", "Due", "Resolved", "Outcome", "Appealed", "Appeal answer", "Appeal answered", "In time", "Legal hold"],
        ...rows.map((g) => [g.number, GRIEVANCES[g.kind as GrievanceKind].label, g.source, at(g.created_at), at(g.acknowledged_at), at(g.due_at), at(g.resolved_at), g.outcome, at(g.appealed_at), g.review, at(g.reviewed_at), g.on_time ? "yes" : "no", g.legal_hold]),
      ]);
    });
  }

  private async take(tx: Tx, id: string, states: string[]) {
    const g = (await tx.query("SELECT id, status, case_id, resolved_by FROM grievances WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!g) throw NOT_FOUND;
    if (!states.includes(g.status)) throw new Problem(409, "wrong_state", "Someone else answered this one already");
    return g;
  }
}

const named = <T extends Record<string, any>>(g: T) => ({ ...g, kind: GRIEVANCES[g.kind as GrievanceKind].label, legal: GRIEVANCES[g.kind as GrievanceKind].minutes < 10_080 });
