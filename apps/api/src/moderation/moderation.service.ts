import { Injectable } from "@nestjs/common";
import { requireFresh } from "../auth/fresh.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type StaffRole, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { refuseOwn } from "../platform/platform.service.js";
import { picture } from "../presence/cards.js";
import { allowed, reasonLabel, type LABELS, type Outcome, type Target } from "./rules.js";

const STAFF: readonly StaffRole[] = ["TNS", "PSA"];
const NOT_FOUND = new Problem(404, "not_found", "Not found");
export const QUEUES = ["open", "appealed", "decided"] as const;

export interface Ruling {
  outcome: Outcome;
  label: (typeof LABELS)[number] | null;
  note: string | null;
  notify: boolean;
}

const images = (keys: string[]) => keys.map((k) => picture(k, "large")).filter(Boolean);

/** S-ADM-04: reports, decisions and appeals. The clocks are in rules.ts and tend_moderation(). */
@Injectable()
export class ModerationService {
  constructor(private readonly db: Db) {}

  /** Legal clocks first, then whatever is due soonest. */
  list(actor: Actor, queue: (typeof QUEUES)[number]) {
    return this.db.platform(actor, STAFF, async (tx) => {
      const { rows } = await tx.query(
        `SELECT c.id, c.target_type AS type, c.snapshot->>'title' AS title, left(c.snapshot->>'text', 140) AS text, c.reason, c.source, c.severity = 1 AS legal, c.due_at, c.status, c.outcome, c.review, c.created_at, c.decided_at,
                (SELECT count(*)::int FROM moderation_reports r WHERE r.case_id = c.id) AS reports, ${BEFORE} AS before
           FROM moderation_cases c WHERE ${queue === "decided" ? "c.status IN ('actioned','closed')" : "c.status = $1"}
          ORDER BY ${queue === "decided" ? "coalesce(c.reviewed_at, c.decided_at) DESC" : "c.severity = 1 DESC, c.due_at"}, c.id LIMIT 200`,
        queue === "decided" ? [] : [queue],
      );
      return rows.map(named);
    });
  }

  get(actor: Actor, id: string) {
    return this.db.platform(actor, STAFF, async (tx) => {
      const c = (
        await tx.query(
          `SELECT c.*, c.severity = 1 AS legal, platform_name(c.decided_by) AS decider, platform_name(c.reviewed_by) AS reviewer, c.decided_by = app_user() AS decided_by_me, t.name AS gallery, ${BEFORE} AS before,
                  content_record(c.target_type, c.target_id::text) AS now FROM moderation_cases c LEFT JOIN tenants t ON t.id = c.tenant_id WHERE c.id = $1`,
          [id],
        )
      ).rows[0];
      if (!c) throw NOT_FOUND;
      const reports = (await tx.query("SELECT * FROM case_reports($1)", [id])).rows;
      const limit = (await tx.query("SELECT effect, label FROM content_limits WHERE target_type = $1 AND target_id = $2", [c.target_type, c.target_id])).rows[0] ?? null;
      const others = (
        await tx.query(
          `SELECT o.id, o.snapshot->>'title' AS title, o.reason, o.outcome, o.review, o.decided_at FROM moderation_cases o
            WHERE o.id <> $1 AND o.decided_at IS NOT NULL AND ((o.target_type = $2 AND o.target_id = $3) OR o.tenant_id = $4 OR o.author_id = $5) ORDER BY o.decided_at DESC LIMIT 20`,
          [id, c.target_type, c.target_id, c.tenant_id, c.author_id],
        )
      ).rows;
      const tickets = (await tx.query("SELECT id, number, created_at AS at FROM grievances WHERE case_id = $1 ORDER BY created_at", [id])).rows;
      const history = (await tx.query("SELECT action, at, diff->>'note' AS note, platform_name(actor_id) AS by FROM audit_log WHERE tenant_id IS NULL AND entity = 'moderation_case' AND entity_id = $1 ORDER BY at", [id])).rows;
      const { title, text, url } = c.snapshot;
      const now = c.now && { text: c.now.text as string | null, images: images(c.now.images), public: c.now.public as boolean };
      return {
        ...named({ id: c.id, type: c.target_type, title, reason: c.reason, source: c.source }),
        text,
        url,
        images: images(c.snapshot.images),
        changed: !now || now.text !== text || String(c.now.images) !== String(c.snapshot.images),
        now,
        gallery: c.tenant_id && { id: c.tenant_id, name: c.gallery },
        legal: c.legal,
        due_at: c.due_at,
        created_at: c.created_at,
        status: c.status,
        before: c.before,
        limit,
        reports: reports.map((r) => ({ ...r, reason: reasonLabel(r.reason) })),
        tickets,
        others: others.map(named),
        history,
        allowed: allowed(c.target_type),
        decision: c.decided_at && { outcome: c.outcome, label: c.label, note: c.note, notify: c.notify, at: c.decided_at, by: c.decider, mine: c.decided_by_me },
        appeal: c.appealed_at && { text: c.appeal_text, at: c.appealed_at, review: c.review, note: c.review_note, by: c.reviewer, reviewed_at: c.reviewed_at },
      };
    });
  }

  decide(actor: Actor, id: string, r: Ruling) {
    requireFresh(actor);
    return this.db.platform(actor, STAFF, async (tx) => {
      const c = await this.take(tx, id, "open");
      if (!allowed(c.target_type).includes(r.outcome)) throw new Problem(400, "invalid_request", "The request is not valid", `A ${c.target_type} cannot be given this decision`);
      if (r.outcome === "label" && !r.label) throw new Problem(422, "label_missing", "Choose the label");
      if (r.outcome !== "dismiss" && !r.note) throw new Problem(422, "reason_missing", "Write the reason, the owner will read it");
      const content = (await tx.query("SELECT content_record($1, $2) AS c", [c.target_type, c.target_id])).rows[0].c;
      if (r.outcome === "dismiss") await tx.query("DELETE FROM content_limits WHERE case_id = $1 AND effect = 'held'", [id]);
      else
        await tx.query(
          `INSERT INTO content_limits AS l (target_type, target_id, tenant_id, effect, label, title, case_id) VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (target_type, target_id) DO UPDATE SET effect = coalesce(EXCLUDED.effect, nullif(l.effect, 'held')), label = coalesce(EXCLUDED.label, l.label), case_id = EXCLUDED.case_id, since = now()`,
          [c.target_type, c.target_id, c.tenant_id, r.outcome === "remove" ? "removed" : r.outcome === "restrict" ? "restricted" : null, r.outcome === "label" ? r.label : null, c.snapshot.title, id],
        );
      await tx.query("UPDATE moderation_cases SET status = $2, outcome = $3, label = $4, note = $5, notify = $6, decided_by = app_user(), decided_at = now() WHERE id = $1", [
        id,
        r.outcome === "dismiss" ? "closed" : "actioned",
        r.outcome,
        r.outcome === "label" ? r.label : null,
        r.note,
        r.notify,
      ]);
      // §12.10 "preserve removed content": what it was at this moment stays in the log, which nobody can change.
      await audit(tx, `moderation.${r.outcome}`, "moderation_case", id, { note: r.note, label: r.label, notify: r.notify, content });
      if (r.outcome !== "dismiss" && r.notify) await emit(tx, "moderation.decided", id, {}, c.tenant_id);
      await tx.query("INSERT INTO outbox (event_id, type, aggregate_id, data) SELECT gen_random_uuid(), 'moderation.reported', id, '{}' FROM moderation_reports WHERE case_id = $1", [id]);
      return { id };
    });
  }

  /** The appeal's answer, by someone who did not decide the case; or taking a decision back before anyone appeals. */
  review(actor: Actor, id: string, outcome: "upheld" | "restored", note: string) {
    requireFresh(actor);
    return this.db.platform(actor, STAFF, async (tx) => {
      const c = await this.take(tx, id, outcome === "restored" ? "actioned" : null, "appealed");
      if (c.status === "appealed" && c.decided_by === actor.userId) throw new Problem(409, "second_reviewer", "You made this decision", "Someone else has to answer the appeal");
      if (outcome === "restored") await tx.query("DELETE FROM content_limits WHERE case_id = $1", [id]);
      await tx.query("UPDATE moderation_cases SET status = 'closed', review = $2, review_note = $3, reviewed_by = app_user(), reviewed_at = now() WHERE id = $1", [id, outcome, note]);
      await audit(tx, `moderation.${outcome}`, "moderation_case", id, { note });
      if (c.notify) await emit(tx, "moderation.decided", id, {}, c.tenant_id);
      return { id };
    });
  }

  private async take(tx: Tx, id: string, ...states: (string | null)[]) {
    const c = (await tx.query("SELECT * FROM moderation_cases WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!c) throw NOT_FOUND;
    if (!states.includes(c.status)) throw new Problem(409, "wrong_state", "Someone else decided this one already");
    if (c.tenant_id) await refuseOwn(tx, c.tenant_id);
    if (c.author_id && (await tx.query("SELECT $1 = app_user() AS mine", [c.author_id])).rows[0].mine) throw new Problem(409, "own_content", "You wrote this", "Someone else has to decide");
    return c as Record<string, any> & { target_type: Target };
  }
}

/** Repeat offenders: how often the same gallery or person was in the wrong in the last 90 days. */
const BEFORE = `(SELECT count(*)::int FROM moderation_cases b WHERE b.id <> c.id AND (b.tenant_id = c.tenant_id OR b.author_id = c.author_id)
   AND b.outcome IN ('remove','restrict','label') AND b.review IS DISTINCT FROM 'restored' AND b.decided_at > now() - interval '90 days')`;

const named = <T extends Record<string, any>>(row: T) => ({ ...row, reason: reasonLabel(row.reason), copyright: row.reason === "copyright" });
