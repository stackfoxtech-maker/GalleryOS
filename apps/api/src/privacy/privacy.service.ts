import { Injectable } from "@nestjs/common";
import { requireFresh } from "../auth/fresh.js";
import { toCsv } from "../common/csv.js";
import { Problem } from "../common/problem.js";
import { zip } from "../common/zip.js";
import { config } from "../config.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { emit } from "../db/outbox.js";
import { readMuteToken, type MailKind } from "../notifications/choices.js";

/** The words beside the news boxes. Bump it when they change. */
export const NEWS_NOTICE = "news-1.0";
/** The words on the last page of signing up and beside the feed box on the privacy page. */
export const SIGN_UP_NOTICE = "su-1.0";
const NOT_FOUND = new Problem(404, "not_found", "Not found");

export interface MailSettings {
  muted: MailKind[];
  quiet_from: string | null;
  quiet_until: string | null;
  timezone: string;
  quiet_all: boolean;
}
const DEFAULTS: MailSettings = { muted: [], quiet_from: "21:00", quiet_until: "09:00", timezone: "Asia/Kolkata", quiet_all: false };

const README = `This is what Gallery OS holds about you.

One .csv file for each kind of record opens in any spreadsheet program. data.json has the same records in one file for another system.
Times are in UTC.

galleries_with_my_details.csv lists the galleries you shared your contact details with. A gallery can also keep notes of its own about
you. It answers for those itself: ask it in your messages. Files sent in a conversation can be downloaded there.
Complaints you sent without signing in are not in here, because we cannot tell that they are yours.
`;

/** S-ACC-08 and MSG-009/010: the person's own page. Row-level security and the functions keep it to their own records. */
@Injectable()
export class PrivacyService {
  constructor(private readonly db: Db) {}

  signUpState(actor: Actor) {
    return this.me({ ...actor, unfinished: true }, async (tx) => (await tx.query("SELECT is_adult(app_user()) AS adult, still_works(app_user()) <> '{}' AS works")).rows[0]);
  }

  finishSignUp(actor: Actor, adult: boolean, feedHistory: boolean) {
    return this.me({ ...actor, unfinished: true }, async (tx) => (await tx.query("SELECT finish_sign_up($1, $2, $3) AS adult", [adult, feedHistory, SIGN_UP_NOTICE])).rows[0]);
  }

  feedHistory(actor: Actor, on: boolean) {
    return this.me(actor, async (tx) => {
      await tx.query("SELECT set_feed_history($1, $2, 'privacy_page')", [on, SIGN_UP_NOTICE]);
      return { on };
    });
  }

  overview(actor: Actor) {
    return this.me(actor, async (tx) => {
      const me = (await tx.query("SELECT u.email, u.display_name AS name, d.due_at AS deletion_due, still_works(u.id) AS works_at, feed_history() AS feed_history FROM users u LEFT JOIN account_deletions d ON d.user_id = u.id WHERE u.id = app_user()")).rows[0];
      const galleries = (await tx.query("SELECT * FROM my_galleries()")).rows;
      const mail = (await tx.query("SELECT muted, left(quiet_from::text, 5) AS quiet_from, left(quiet_until::text, 5) AS quiet_until, timezone, quiet_all FROM mail_settings WHERE user_id = app_user()")).rows[0] ?? DEFAULTS;
      return { ...me, galleries, mail };
    });
  }

  /** Bible: GET /v1/me/consents. Every yes and no, newest first. */
  consents(actor: Actor) {
    return this.me(actor, async (tx) => ((await tx.query("SELECT my_data()->'consents' AS c")).rows[0].c ?? []).reverse());
  }

  news(actor: Actor, gallery: string, purpose: string, on: boolean) {
    return this.me(actor, async (tx) => found(await tx.query("SELECT set_marketing($1, $2, $3, $4) AS ok", [gallery, purpose, on, NEWS_NOTICE]), gallery));
  }

  takeBack(actor: Actor, gallery: string) {
    return this.me(actor, async (tx) => found(await tx.query("SELECT take_back($1) AS ok", [gallery]), gallery));
  }

  rename(actor: Actor, name: string) {
    return this.me(actor, async (tx) => {
      await tx.query("SELECT rename_me($1)", [name]);
      return { name };
    });
  }

  mail(actor: Actor, s: MailSettings) {
    return this.me(actor, async (tx) => {
      await tx.query(
        `INSERT INTO mail_settings (user_id, muted, quiet_from, quiet_until, timezone, quiet_all) VALUES (app_user(), $1, $2, $3, $4, $5)
         ON CONFLICT (user_id) DO UPDATE SET muted = EXCLUDED.muted, quiet_from = EXCLUDED.quiet_from, quiet_until = EXCLUDED.quiet_until, timezone = EXCLUDED.timezone, quiet_all = EXCLUDED.quiet_all`,
        [s.muted, s.quiet_from, s.quiet_until, s.timezone, s.quiet_all],
      );
      return s;
    });
  }

  /** shortcut: made while it downloads, as a gallery's export; make it a job when someone's takes longer than a request may. */
  download(actor: Actor): Promise<Buffer> {
    requireFresh(actor);
    return this.me(actor, async (tx) => {
      const data = (await tx.query<{ d: Record<string, Record<string, unknown>[] | null> }>("SELECT my_data() || jsonb_build_object('documents_sent_to_me', my_documents()) AS d")).rows[0]!.d;
      const files: Record<string, string> = { "README.txt": README, "data.json": JSON.stringify(data, null, 2) };
      for (const [name, rows] of Object.entries(data)) {
        if (rows) files[`${name}.csv`] = toCsv([Object.keys(rows[0]!), ...rows.map((r) => Object.values(r).map((v) => (Array.isArray(v) ? v.join(", ") : v)))]);
      }
      return zip(files);
    });
  }

  /** Bible: DELETE /v1/me. After a week, so a mistake or a stranger can still be stopped. */
  askDeletion(actor: Actor) {
    requireFresh(actor);
    return this.me(actor, async (tx) => {
      const { works } = (await tx.query("SELECT still_works(app_user()) AS works")).rows[0];
      if (works.length) throw new Problem(409, "still_works", `You still work at ${works.join(", ")}`, "Ask an owner to end your access first. If you are the only owner, send us a complaint of the kind My personal data");
      const { rowCount } = await tx.query("INSERT INTO account_deletions (user_id) VALUES (app_user()) ON CONFLICT DO NOTHING");
      if (rowCount) await emit(tx, "account.deletion", actor.userId!);
      return (await tx.query("SELECT due_at FROM account_deletions WHERE user_id = app_user()")).rows[0];
    });
  }

  keepAccount(actor: Actor) {
    return this.me(actor, async (tx) => {
      await tx.query("DELETE FROM account_deletions WHERE user_id = app_user() AND done_at IS NULL");
      return { kept: true };
    });
  }

  /** From the link in an email. */
  muteKind(token: string): MailKind {
    const read = readMuteToken(config.fieldKey, token);
    if (!read) throw NOT_FOUND;
    return read.kind;
  }

  async mute(token: string) {
    const read = readMuteToken(config.fieldKey, token);
    if (!read) throw NOT_FOUND;
    await this.db.tx({}, (tx) => tx.query("SELECT mute_mail($1, $2)", [read.user, read.kind]));
    return { kind: read.kind };
  }

  private me<T>(actor: Actor, work: (tx: Tx) => Promise<T>) {
    return this.db.tx({ ...actor, tenantId: undefined }, work);
  }
}

function found(result: { rows: { ok: boolean }[] }, id: string) {
  if (!result.rows[0]!.ok) throw NOT_FOUND;
  return { id };
}
