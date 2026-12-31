import { createHmac } from "node:crypto";
import { sealMatches } from "../consignments/document.js";
import type { Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import type { Email } from "./messages.js";

/** MSG-009: the emails a person can turn off. Everything else (codes, security, documents, decisions, money) always comes. */
export const MAIL_KINDS = ["messages", "enquiries", "reminders"] as const;
export type MailKind = (typeof MAIL_KINDS)[number];

const OPTIONAL: Record<string, MailKind> = {
  "message.sent": "messages",
  "enquiry.received": "enquiries",
  "message.received": "enquiries",
  "thread.waiting": "reminders",
  "hold.expiring": "reminders",
  "hold.expired": "reminders",
  "waitlist.free": "reminders",
  "offer.expiring": "reminders",
  "offer.expired": "reminders",
  "consignment.expiring": "reminders",
  "payout.due": "reminders",
  "invoice.overdue": "reminders",
};

const seal = (key: Buffer, user: string, kind: string) => createHmac("sha256", key).update(`mail-choice:${user}:${kind}`).digest("base64url").slice(0, 32);
/** What the link at the end of an email carries, so one tap is enough and nobody has to sign in. */
export const muteToken = (key: Buffer, user: string, kind: MailKind) => `${user}.${kind}.${seal(key, user, kind)}`;
export function readMuteToken(key: Buffer, token: string): { user: string; kind: MailKind } | null {
  const [user = "", kind = "", given = ""] = token.split(".");
  return /^[0-9a-f-]{36}$/.test(user) && (MAIL_KINDS as readonly string[]).includes(kind) && sealMatches(seal(key, user, kind), given) ? { user, kind: kind as MailKind } : null;
}

interface Event {
  event_id: string;
  tenant_id: string | null;
  type: string;
  aggregate_id: string;
  data: { to?: string };
}

/**
 * An optional email becomes one event for each person, in the same transaction: due now, or when their quiet hours end
 * (MSG-010). That event then sends its own copy, after asking once more whether the person still wants it.
 */
export async function chosen(tx: Tx, event: Event, email: Email | null, links: { key: Buffer; webUrl: string }): Promise<Email | null> {
  const kind = OPTIONAL[event.type];
  if (!email || !kind) return email;
  const { rows } = await tx.query<{ user_id: string; email: string; muted: boolean; wake: Date | null }>("SELECT * FROM mail_choices($1, $2)", [email.to, kind]);
  const wanted = rows.filter((r) => !r.muted);
  if (!event.data.to) {
    for (const r of wanted) {
      await tx.query("INSERT INTO outbox (event_id, tenant_id, type, aggregate_id, data, next_attempt_at) VALUES ($1, $2, $3, $4, $5, coalesce($6, now()))", [
        uuidv7(), event.tenant_id, event.type, event.aggregate_id, JSON.stringify({ to: r.user_id }), r.wake,
      ]);
    }
    await tx.query("SELECT finish_outbox($1, NULL)", [event.event_id]);
    return null;
  }
  const me = wanted.find((r) => r.user_id === event.data.to);
  if (!me) return null;
  const link = `${links.webUrl}/unsubscribe/${muteToken(links.key, me.user_id, kind)}`;
  return {
    ...email,
    to: [me.email],
    text: `${email.text}\nStop these emails, or choose when they come:\n${link}\n`,
    headers: { "List-Unsubscribe": `<${link}/now>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}
