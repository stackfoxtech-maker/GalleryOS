import { Injectable } from "@nestjs/common";
import { Problem } from "../common/problem.js";
import { Db, type Actor } from "../db/db.service.js";
import { reasonLabel, REASONS, type Reason, type Target } from "./rules.js";

const NOT_FOUND = new Problem(404, "not_found", "Not found");

/** What people outside the platform's staff do: report content, read a decision about their own, and appeal it once. */
@Injectable()
export class ReportsDeskService {
  constructor(private readonly db: Db) {}

  report(actor: Actor, r: { type: Target; target: string; reason: Reason; note: string | null }) {
    const { severity, minutes } = REASONS[r.reason];
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const { rows } = await tx.query("SELECT report_content($1, $2, $3, $4, $5, $6) AS id", [r.type, r.target, r.reason, r.note, severity, minutes]).catch((e) => {
        if (e.code === "23514" && e.message === "too_many_reports") throw new Problem(429, "too_many", "You sent many reports today", "Try again tomorrow, or write to us from the help page");
        throw e;
      });
      if (!rows[0].id) throw NOT_FOUND;
      return { received: true }; // not which case: that is between us and the owner
    });
  }

  decision(actor: Actor, id: string) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const c = (await tx.query("SELECT my_case($1) AS c", [id])).rows[0].c;
      if (!c) throw NOT_FOUND;
      return { ...c, reason: reasonLabel(c.reason), copyright: c.reason === "copyright" };
    });
  }

  /** ADM-003, ADM-004: for a copyright decision this is the counter-notice, so it needs their statement of right. */
  appeal(actor: Actor, id: string, statement: string, declared: boolean) {
    return this.db.tx({ ...actor, tenantId: undefined }, async (tx) => {
      const c = (await tx.query("SELECT my_case($1) AS c", [id])).rows[0].c;
      if (!c) throw NOT_FOUND;
      if (c.reason === "copyright" && !declared) throw new Problem(422, "declaration_missing", "Confirm that you own the rights or have permission");
      const done = (await tx.query("SELECT appeal_case($1, $2) AS done", [id, statement])).rows[0].done;
      if (!done) throw new Problem(409, "no_appeal", "This decision cannot be appealed any more");
      return { id };
    });
  }

  /** What is limited for the gallery now, for its dashboard. */
  limits(actor: Actor) {
    return this.db.tx(actor, async (tx) => (await tx.query("SELECT target_type AS type, target_id AS id, title, effect, label, case_id, since FROM content_limits ORDER BY since DESC LIMIT 50")).rows);
  }
}
