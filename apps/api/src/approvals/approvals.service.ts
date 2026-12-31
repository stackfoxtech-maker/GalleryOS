import { Injectable } from "@nestjs/common";
import { requireFresh } from "../auth/fresh.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { ExportsService } from "../exports/exports.service.js";
import { ArtworksService } from "../inventory/artworks.service.js";
import { InvoicesService } from "../sales/invoices.service.js";
import { PaymentsService, type Money } from "../sales/payments.service.js";
import { ACTION_NAMES, ACTIONS, approvers, mayRequest, type Action } from "./actions.js";

export interface ApprovalRequest {
  action: Action;
  entityId: string;
  payload: Record<string, unknown>;
  reason: string;
}

const NOT_FOUND = new Problem(404, "not_found", "Not found");
const rupees = (minor: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(minor / 100);

/**
 * S-DSH-05: someone asks, someone else decides, and approving does it, in the approver's name and in one transaction.
 * shortcut: requests close when someone next looks at the list rather than on the minute.
 */
@Injectable()
export class ApprovalsService {
  constructor(
    private readonly db: Db,
    private readonly invoices: InvoicesService,
    private readonly payments: PaymentsService,
    private readonly artworks: ArtworksService,
    private readonly exports: ExportsService,
  ) {}

  /** What the person can decide, and what they asked for themselves. */
  list(actor: Actor, open: boolean) {
    return this.db.tx(actor, async (tx) => {
      await this.expire(tx);
      const { rows } = await tx.query(
        `SELECT p.id, p.action, p.entity, p.entity_id, p.summary, p.reason, p.status, p.decision_note, p.single_approver, p.requested_at, p.expires_at, p.decided_at,
                r.display_name AS requested_by, d.display_name AS decided_by, p.requested_by = app_user() AS mine, p.action = ANY ($1) AS can_decide
           FROM approvals p JOIN users r ON r.id = p.requested_by LEFT JOIN users d ON d.id = p.decided_by
          WHERE (p.requested_by = app_user() OR p.action = ANY ($1)) AND (p.status = 'pending') = $2
          ORDER BY CASE WHEN $2 THEN p.requested_at END, p.decided_at DESC NULLS LAST, p.id DESC LIMIT 100`,
        [await this.decides(tx), open],
      );
      return { approvals: rows };
    });
  }

  request(actor: Actor, input: ApprovalRequest) {
    return this.db.tx(actor, async (tx) => {
      if (!(await mayRequest(tx)).includes(input.action)) throw new Problem(403, "forbidden", "You do not have access to this", `You cannot ask for this (${input.action})`);
      await this.expire(tx);
      const id = uuidv7();
      const summary = await this.describe(tx, input);
      const { rowCount } = await tx.query(
        `INSERT INTO approvals (id, tenant_id, action, entity, entity_id, payload, summary, reason, requested_by)
         VALUES ($1, app_tenant(), $2, $3, $4, $5, $6, $7, app_user()) ON CONFLICT DO NOTHING`,
        [id, input.action, ACTIONS[input.action].entity, input.entityId, JSON.stringify(input.payload), summary, input.reason],
      );
      if (!rowCount) throw new Problem(409, "already_requested", "This is already waiting for approval");
      await emit(tx, "approval.requested", id, {});
      await audit(tx, "approval.request", "approval", id, { action: input.action, entity_id: input.entityId, ...input.payload });
      return { id };
    });
  }

  decide(actor: Actor, id: string, approve: boolean, note: string | null) {
    return this.db.tx(actor, async (tx) => {
      const row = await this.pending(tx, id);
      const action = row.action as Action;
      if (!(await this.decides(tx)).includes(action)) throw row.requested_by === actor.userId ? new Problem(403, "forbidden", "You cannot approve this yourself") : NOT_FOUND;
      const self = row.requested_by === actor.userId;
      if (self && (await approvers(tx, action)).some((a) => a.id !== actor.userId)) {
        throw new Problem(403, "self_approval", "Someone else has to decide this", "You asked for it, and another person can approve it");
      }
      if (self && approve) requireFresh(actor); // the single-approver rule, §6.7
      await tx.query("UPDATE approvals SET status = $2, decided_by = app_user(), decided_at = now(), decision_note = $3, single_approver = $4 WHERE id = $1", [
        id, approve ? "approved" : "rejected", note, self,
      ]);
      await audit(tx, approve ? "approval.approve" : "approval.reject", "approval", id, { note, single_approver: self });
      if (approve) await this.run(tx, actor, action, row.entity_id, row.payload, row.reason, id);
      if (!self) await emit(tx, "approval.decided", id, {});
      return { id, status: approve ? "approved" : "rejected" };
    });
  }

  cancel(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      const row = await this.pending(tx, id);
      if (row.requested_by !== actor.userId) throw NOT_FOUND;
      await tx.query("UPDATE approvals SET status = 'cancelled' WHERE id = $1", [id]);
      await audit(tx, "approval.cancel", "approval", id);
      return { id };
    });
  }

  private async pending(tx: Tx, id: string) {
    const row = (await tx.query("SELECT *, expires_at <= now() AS late FROM approvals WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!row) throw NOT_FOUND;
    if (row.status !== "pending" || row.late) throw new Problem(409, "closed", "This request is closed", row.late ? "It ran out. Ask again if it is still needed" : `It was ${row.status}`);
    return row;
  }

  private async expire(tx: Tx) {
    await tx.query("UPDATE approvals SET status = 'expired' WHERE status = 'pending' AND expires_at <= now()");
  }

  private async decides(tx: Tx): Promise<Action[]> {
    const found: Action[] = [];
    const me = (await tx.query<{ id: string }>("SELECT app_user() AS id")).rows[0]!.id;
    for (const name of ACTION_NAMES) if ((await approvers(tx, name)).some((a) => a.id === me)) found.push(name);
    return found;
  }

  /** What is asked for, in the approver's words. It also proves that the asker may see the thing. */
  private async describe(tx: Tx, { action, entityId, payload }: ApprovalRequest): Promise<string> {
    switch (action) {
      case "credit_note": {
        const i = await this.invoices.visible(tx, entityId);
        return `Cancel ${i.number} for ${i.buyer_name}, ${rupees(i.total_minor)}, with a credit note`;
      }
      case "discount": {
        const i = await this.invoices.visible(tx, entityId);
        return `Issue an invoice with a discount over the limit, for ${i.buyer_name}, ${rupees(i.total_minor)}`;
      }
      case "refund": {
        const p = await this.payments.find(tx, entityId);
        return `Refund ${rupees(payload.amount as number)} of ${p.receipt_number}, ${p.buyer_name}`;
      }
      case "inventory_export":
      case "contact_export": {
        const me = (await tx.query("SELECT id, display_name FROM users WHERE id = app_user()")).rows[0];
        if (me.id !== entityId) throw NOT_FOUND;
        const [kind, what] = action === "contact_export" ? (["contacts", "contacts"] as const) : (["inventory", "works"] as const);
        return `Let ${me.display_name} download a list of ${await this.exports.size(tx, kind)} ${what}`;
      }
      default: {
        const w = (await tx.query("SELECT title, inventory_no, retail_price_minor FROM artworks WHERE id = $1", [entityId])).rows[0];
        if (!w) throw NOT_FOUND;
        const name = `${w.title} (${w.inventory_no})`;
        if (action === "publish") return `Publish ${name}`;
        if (action === "archive") return `Archive ${name}`;
        return `Change the price of ${name} from ${w.retail_price_minor == null ? "none" : rupees(w.retail_price_minor)} to ${rupees(payload.retail_price_minor as number)}`;
      }
    }
  }

  /** Each of these checks the approver's own permission again. A refusal undoes the approval too. */
  private async run(tx: Tx, actor: Actor, action: Action, id: string, payload: Record<string, unknown>, reason: string, approvalId: string): Promise<unknown> {
    switch (action) {
      case "credit_note":
        return this.invoices.creditIn(tx, id, reason);
      case "discount":
        return this.invoices.issueIn(tx, actor, id, payload.total_minor as number);
      case "refund":
        return this.payments.refundIn(tx, id, payload as unknown as Money, reason);
      case "price":
        return this.artworks.setPriceIn(tx, id, payload.retail_price_minor as number);
      case "publish":
        return this.artworks.setPublishedIn(tx, id, true);
      case "archive":
        return this.artworks.setArchivedIn(tx, id, true);
      case "inventory_export":
        return this.exports.allowIn(tx, "inventory", id, approvalId);
      case "contact_export":
        return this.exports.allowIn(tx, "contacts", id, approvalId);
    }
  }
}
