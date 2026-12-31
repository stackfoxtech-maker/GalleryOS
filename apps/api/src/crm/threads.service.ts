import { Injectable } from "@nestjs/common";
import { hasPermission, ownOnly, requirePermission } from "../access/access.js";
import { threatIn } from "../common/malware.js";
import { Problem } from "../common/problem.js";
import { openBytes, seal } from "../common/secret-box.js";
import { config } from "../config.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { uuidv7 } from "../db/uuid.js";
import { flagOn, requireFlag } from "../system/flags.js";
import { HELD, suspicious } from "../moderation/rules.js";
import { fileType } from "../platform/rules.js";
import { CARD, card } from "../presence/cards.js";
import { ADVISORS, VISIBLE } from "./contacts.service.js";

const NOT_FOUND = new Problem(404, "not_found", "Not found");
/** §12.7 anti-abuse, for the person's side. */
const DAILY_MESSAGES = 100;
export const THREAD_QUEUES = ["waiting", "mine", "all", "spam"] as const;

export interface NewFile {
  name: string;
  data: Buffer;
}
export interface NewMessage {
  body: string;
  file: NewFile | null;
}

/** Whether files can be sent at all: without a scanner none may (S-ACC-04 "attachments are scanned before delivery"). */
export const filesOn = () => config.clamav !== null;

/** The file as it may be stored. Its type is what its bytes say, whatever its name does. */
async function checked(file: NewFile | null) {
  if (!file) return null;
  if (!config.clamav) throw new Problem(409, "files_off", "Files cannot be sent yet");
  const mime = fileType(file.data);
  if (!mime) throw new Problem(400, "invalid_file", "The file must be a PDF, JPEG or PNG");
  const threat = await threatIn(file.data, config.clamav).catch(() => {
    throw new Problem(409, "scanner_down", "We could not check the file", "Send the message without it, or try again later");
  });
  if (threat) throw new Problem(422, "file_refused", "This file is not safe", "Our malware check found something in it, so it was not sent");
  return { ...file, mime };
}

/**
 * Writes a message in a thread, inside the gallery's transaction. A link from a new account waits for a moderator.
 * Says whether the other side should get an email: not when one went out minutes ago and is still unread.
 */
export async function write(tx: Tx, threadId: string, fromGallery: boolean, message: { body: string; file?: (NewFile & { mime: string }) | null }) {
  const reader = fromGallery ? "person_read_at" : "gallery_read_at";
  const { quiet } = (
    await tx.query(
      `SELECT EXISTS (SELECT 1 FROM messages m WHERE m.thread_id = t.id AND m.from_gallery = $2 AND message_limit(m.id) IS NULL AND m.created_at > greatest(coalesce(t.${reader}, '-infinity'), now() - interval '10 minutes')) AS quiet FROM threads t WHERE t.id = $1 FOR UPDATE`,
      [threadId, fromGallery],
    )
  ).rows[0];
  const id = uuidv7();
  await tx.query("INSERT INTO messages (id, tenant_id, thread_id, from_gallery, author_id, body) VALUES ($1, app_tenant(), $2, $3, app_user(), $4)", [id, threadId, fromGallery, message.body]);
  if (message.file) {
    const { name, mime, data } = message.file;
    const { rows } = await tx.query("SELECT app_tenant()::text AS t");
    await requireFlag(tx, "message_files");
    await tx.query("INSERT INTO message_files (id, tenant_id, message_id, file_name, mime, size, data_enc) VALUES ($1, app_tenant(), $2, $3, $4, $5, $6)", [uuidv7(), id, name, mime, data.length, seal(config.fieldKey, rows[0].t, data)]);
  }
  if (fromGallery) {
    await tx.query("UPDATE threads SET last_at = now(), waiting_since = NULL, gallery_read_at = now() WHERE id = $1", [threadId]);
    return { id, held: false, tell: !quiet };
  }
  const { age } = (await tx.query("SELECT extract(epoch FROM now() - created_at)::float / 86400 AS age FROM users WHERE id = app_user()")).rows[0];
  const held = suspicious(message.body, age);
  await tx.query(`UPDATE threads SET person_read_at = now()${held ? "" : ", last_at = now(), waiting_since = CASE WHEN spam_at IS NULL THEN coalesce(waiting_since, now()) END"} WHERE id = $1`, [threadId]);
  return { id, held, tell: !held && !quiet };
}

/** After everything about the message is written: from here the gallery cannot read it. */
export const hold = (tx: Tx, id: string) => tx.query("SELECT hold_message($1, $2, $3)", [id, HELD.severity, HELD.minutes]);

const enter = (tx: Tx, tenant: string) => tx.query("SELECT set_config('app.tenant_id', $1, true)", [tenant]);
const INFO = "i.gallery, i.slug, i.listed, i.verified, i.open, i.blocked, i.reply_hours";

/** S-ACC-04 for the collector and S-CRM-03 for the gallery. Row-level security keeps each to their own side. */
@Injectable()
export class ThreadsService {
  constructor(private readonly db: Db) {}

  // --- The collector -----------------------------------------------------------------------------------

  mine(actor: Actor) {
    return this.me(actor, async (tx) => {
      // shortcut: the 200 latest conversations; page them when someone has more.
      const { rows } = await tx.query(
        `SELECT t.id, i.gallery, i.blocked, t.last_at, left(m.body, 140) AS last, m.from_gallery,
                EXISTS (SELECT 1 FROM messages u WHERE u.thread_id = t.id AND u.from_gallery AND u.created_at > coalesce(t.person_read_at, '-infinity')) AS unread
           FROM threads t CROSS JOIN LATERAL thread_info(t.id) i
           LEFT JOIN LATERAL (SELECT body, from_gallery FROM messages x WHERE x.thread_id = t.id ORDER BY x.created_at DESC, x.id DESC LIMIT 1) m ON true
          WHERE t.left_at IS NULL ORDER BY t.last_at DESC, t.id LIMIT 200`,
      );
      return rows;
    });
  }

  read(actor: Actor, id: string) {
    return this.me(actor, async (tx) => {
      const { tenant_id, spam, person_read_at, gallery_read_at, ...thread } = await this.own(tx, id);
      return { ...thread, files_on: filesOn() && (await flagOn(tx, "message_files", tenant_id)), seen_at: gallery_read_at, messages: await this.messages(tx, id, true) };
    });
  }

  async answer(actor: Actor, id: string, input: NewMessage) {
    const file = await checked(input.file);
    return this.me(actor, async (tx) => {
      const thread = await this.own(tx, id);
      if (thread.blocked) throw new Problem(409, "blocked", `You blocked ${thread.gallery}`, "Allow it again to write");
      if (!thread.open) throw new Problem(409, "closed", `${thread.gallery} cannot take messages now`);
      const { sent } = (await tx.query("SELECT count(*)::int AS sent FROM messages WHERE author_id = app_user() AND NOT from_gallery AND created_at > now() - interval '1 day'")).rows[0];
      if (sent >= DAILY_MESSAGES) throw new Problem(429, "too_many", "You have sent a lot of messages today", "Try again tomorrow");
      await enter(tx, thread.tenant_id);
      const { id: message, held, tell } = await write(tx, id, false, { body: input.body, file });
      if (tell && !thread.spam) await emit(tx, "message.received", message);
      if (held) await hold(tx, message);
      return { id: message, held };
    });
  }

  markRead(actor: Actor, id: string) {
    return this.me(actor, async (tx) => {
      await enter(tx, (await this.own(tx, id)).tenant_id);
      await tx.query("UPDATE threads SET person_read_at = now() WHERE id = $1", [id]);
      return { id };
    });
  }

  /** It leaves their list and the gallery can write no more. What was written stays with the gallery's records. */
  leave(actor: Actor, id: string) {
    return this.me(actor, async (tx) => {
      await enter(tx, (await this.own(tx, id)).tenant_id);
      await tx.query("UPDATE threads SET left_at = now(), waiting_since = NULL WHERE id = $1", [id]);
      return { id };
    });
  }

  file(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      if (actor.tenantId) {
        await requirePermission(tx, "crm.contact.read");
        const own = await ownOnly(tx, "crm.contact.read");
        const { rowCount } = await tx.query(`SELECT 1 FROM message_files f JOIN messages m ON m.id = f.message_id JOIN threads t ON t.id = m.thread_id JOIN contacts c ON c.id = t.contact_id WHERE f.id = $1 AND ${VISIBLE("$2")}`, [id, own]);
        if (!rowCount) throw NOT_FOUND;
      }
      const { rows } = await tx.query("SELECT tenant_id, mime, file_name, data_enc FROM message_files WHERE id = $1", [id]);
      if (!rows[0]) throw NOT_FOUND;
      return { mime: rows[0].mime as string, name: rows[0].file_name as string, data: openBytes(config.fieldKey, rows[0].tenant_id, rows[0].data_enc) };
    });
  }

  // --- The gallery -------------------------------------------------------------------------------------

  /** Queues of S-CRM-03: who waits for an answer (the longest first), mine, everyone, and spam. */
  list(actor: Actor, queue: (typeof THREAD_QUEUES)[number], page: number) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.read");
      const where = { waiting: "t.waiting_since IS NOT NULL AND t.spam_at IS NULL", mine: "c.advisor_id = app_user() AND t.spam_at IS NULL", all: "t.spam_at IS NULL", spam: "t.spam_at IS NOT NULL" }[queue];
      const { rows } = await tx.query(
        `SELECT t.id, c.full_name AS name, u.display_name AS advisor, t.last_at, t.waiting_since, left(m.body, 140) AS last, m.from_gallery, e.id AS enquiry_id
           FROM threads t JOIN contacts c ON c.id = t.contact_id LEFT JOIN users u ON u.id = c.advisor_id
           JOIN LATERAL (SELECT body, from_gallery FROM messages x WHERE x.thread_id = t.id ORDER BY x.created_at DESC, x.id DESC LIMIT 1) m ON true
           JOIN LATERAL (SELECT e.id FROM enquiries e JOIN messages q ON q.id = e.message_id WHERE q.thread_id = t.id ORDER BY e.created_at DESC, e.id LIMIT 1) e ON true
          WHERE ${where} AND ${VISIBLE("$1")} ORDER BY ${queue === "waiting" ? "t.waiting_since" : "t.last_at DESC"}, t.id LIMIT 51 OFFSET $2`,
        [await ownOnly(tx, "crm.contact.read"), (page - 1) * 50],
      );
      return { threads: rows.slice(0, 50), more: rows.length > 50 };
    });
  }

  get(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.read");
      const { blocked, ...thread } = await this.gallerys(tx, id);
      const advisors = (await hasPermission(tx, "crm.contact.write")) ? (await tx.query(`${ADVISORS} ORDER BY name, u.id`)).rows : [];
      const notes = (await tx.query("SELECT x.id, x.body, x.created_at AS at, u.display_name AS by FROM activities x JOIN users u ON u.id = x.created_by WHERE x.contact_id = $1 AND x.kind = 'note' ORDER BY x.created_at DESC LIMIT 20", [thread.contact_id])).rows;
      return { ...thread, open: thread.open && !blocked, files_on: filesOn() && (await flagOn(tx, "message_files")), advisors, notes, messages: await this.messages(tx, id, false) };
    });
  }

  async reply(actor: Actor, id: string, input: NewMessage) {
    const file = await checked(input.file);
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.write");
      const thread = await this.gallerys(tx, id);
      // The same words for both, so a gallery does not learn that it was blocked.
      if (!thread.open || thread.blocked) throw new Problem(409, "closed", `${thread.name} no longer takes messages here`);
      const { id: message, tell } = await write(tx, id, true, { body: input.body, file });
      await tx.query("UPDATE enquiries SET first_reply_at = now() WHERE first_reply_at IS NULL AND message_id IN (SELECT id FROM messages WHERE thread_id = $1)", [id]);
      if (tell) await emit(tx, "message.sent", message);
      return { id: message };
    });
  }

  galleryRead(actor: Actor, id: string) {
    return this.change(actor, id, (tx) => tx.query("UPDATE threads SET gallery_read_at = now() WHERE id = $1", [id]));
  }

  /** Spam leaves every queue and sends nobody an email; the person is not told. */
  spam(actor: Actor, id: string, spam: boolean) {
    return this.change(actor, id, async (tx) => {
      await tx.query("UPDATE threads t SET spam_at = CASE WHEN $2 THEN now() END, waiting_since = (SELECT CASE WHEN NOT $2 AND NOT m.from_gallery THEN m.created_at END FROM messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) WHERE id = $1", [id, spam]);
      await audit(tx, spam ? "thread.spam" : "thread.not_spam", "thread", id);
    });
  }

  /** MSG-003: the conversation belongs to whoever looks after the contact. */
  assign(actor: Actor, id: string, advisor: string | null) {
    return this.change(actor, id, async (tx, thread) => {
      if (advisor && !(await tx.query(`SELECT 1 FROM (${ADVISORS}) s WHERE s.id = $1`, [advisor])).rowCount) throw new Problem(400, "invalid_request", "The request is not valid", "advisor_id is not someone who can look after contacts");
      await tx.query("UPDATE contacts SET advisor_id = $2 WHERE id = $1", [thread.contact_id, advisor]);
      await audit(tx, "contact.assign", "contact", thread.contact_id, { advisor_id: advisor });
    });
  }

  templates(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.read");
      return (await tx.query("SELECT id, name, body FROM reply_templates ORDER BY lower(name)")).rows;
    });
  }

  /** The same name again replaces the text. */
  saveTemplate(actor: Actor, name: string, body: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.write");
      const { rows } = await tx.query("INSERT INTO reply_templates (id, tenant_id, name, body) VALUES ($1, app_tenant(), $2, $3) ON CONFLICT (tenant_id, name) DO UPDATE SET body = EXCLUDED.body RETURNING id", [uuidv7(), name, body]);
      return rows[0] as { id: string };
    });
  }

  deleteTemplate(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.write");
      if (!(await tx.query("DELETE FROM reply_templates WHERE id = $1", [id])).rowCount) throw NOT_FOUND;
      return { id };
    });
  }

  // --- Shared ------------------------------------------------------------------------------------------

  private me<T>(actor: Actor, work: (tx: Tx) => Promise<T>) {
    return this.db.tx({ ...actor, tenantId: undefined }, work);
  }

  private async own(tx: Tx, id: string) {
    const { rows } = await tx.query(`SELECT t.id, t.tenant_id, t.person_read_at, t.gallery_read_at, t.spam_at IS NOT NULL AS spam, ${INFO} FROM threads t CROSS JOIN LATERAL thread_info(t.id) i WHERE t.id = $1 AND t.left_at IS NULL`, [id]);
    if (!rows[0]) throw NOT_FOUND;
    return rows[0];
  }

  private async gallerys(tx: Tx, id: string) {
    const { rows } = await tx.query(
      `SELECT t.id, t.contact_id, c.full_name AS name, c.advisor_id, t.waiting_since, t.person_read_at AS seen_at, t.spam_at IS NOT NULL AS spam, i.open, i.blocked, i.gallery
         FROM threads t JOIN contacts c ON c.id = t.contact_id CROSS JOIN LATERAL thread_info(t.id) i WHERE t.id = $1 AND ${VISIBLE("$2")}`,
      [id, await ownOnly(tx, "crm.contact.read")],
    );
    if (!rows[0]) throw NOT_FOUND;
    return rows[0] as Record<string, any>;
  }

  private change(actor: Actor, id: string, work: (tx: Tx, thread: Record<string, any>) => Promise<unknown>) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "crm.contact.write");
      await work(tx, await this.gallerys(tx, id));
      return { id };
    });
  }

  /** In order, each with its works and files. shortcut: the last 500; page them when a conversation gets longer. */
  private async messages(tx: Tx, thread: string, person: boolean) {
    const rows = (
      await tx.query(
        `SELECT * FROM (SELECT m.id, m.from_gallery, m.body, m.created_at AS at, message_limit(m.id) AS "limit", u.display_name AS by FROM messages m LEFT JOIN users u ON u.id = m.author_id AND m.from_gallery WHERE m.thread_id = $1 ORDER BY m.created_at DESC, m.id DESC LIMIT 500) x ORDER BY at, id`,
        [thread],
      )
    ).rows;
    const ids = rows.map((r) => r.id);
    const works = (await tx.query(`SELECT * FROM message_works($1)`, [ids])).rows;
    const listed = (await tx.query(`SELECT ${CARD} FROM listed_works WHERE id = ANY ($1)`, [works.map((w) => w.artwork_id)])).rows.map(card);
    const files = (await tx.query("SELECT id, message_id, file_name AS name, mime, size FROM message_files WHERE message_id = ANY ($1) ORDER BY id", [ids])).rows;
    return rows.map(({ by, ...m }) => ({
      ...m,
      body: m.limit === "removed" ? null : m.body,
      ...(!person && { by }), // a collector deals with the gallery, not with one of its people
      works: works.filter((w) => w.message_id === m.id).map((w) => ({ title: w.title, work: listed.find((l) => l.slug === w.slug) ?? null })),
      files: files.filter((f) => f.message_id === m.id).map(({ message_id, ...f }) => f),
    }));
  }
}
