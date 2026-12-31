import type { Metadata } from "next";
import Link from "next/link";
import { asPerson } from "../../../../lib/visitor";
import { ActionForm } from "../../../app/action-form";
import { ChangeEmail } from "./change-email";
import { deleteAccount, keepAccount, rename, saveFeed, saveMail, saveNews, takeBack } from "./actions";

export const metadata: Metadata = { title: "Privacy and emails · Gallery OS" };

interface Held {
  id: string;
  gallery: string;
  slug: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  since: string;
  thread_id: string | null;
  email_marketing: boolean;
  whatsapp_marketing: boolean;
  withdrawn_at: string | null;
  kept: string[] | null;
  kept_until: string | null;
}
interface Privacy {
  email: string;
  name: string;
  works_at: string[];
  deletion_due: string | null;
  galleries: Held[];
  feed_history: boolean;
  mail: { muted: string[]; quiet_from: string | null; quiet_until: string | null; timezone: string; quiet_all: boolean };
}

const KINDS = { messages: "A gallery wrote to me", enquiries: "Someone wrote to a gallery I work for", reminders: "Reminders for my work: holds and agreements that end, people who wait, payouts that are due" };
/** As the API takes them (privacy.controller.ts). */
const TIMEZONES: Record<string, string> = {
  "Asia/Kolkata": "India",
  "Asia/Dubai": "Dubai",
  "Asia/Singapore": "Singapore",
  "Asia/Tokyo": "Tokyo",
  "Australia/Sydney": "Sydney",
  "Europe/London": "London",
  "Europe/Paris": "Paris, Berlin, Rome",
  "America/New_York": "New York",
  "America/Los_Angeles": "Los Angeles",
};
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
const moment = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** S-ACC-08: what is held, who can see it and how to take it back; MSG-009 and MSG-010 which emails come when. */
export default async function PrivacyPage() {
  const me = (await asPerson<Privacy>("/me/privacy", "/me/privacy"))!;
  return (
    <div className="measure">
      <h1>Privacy and emails</h1>
      {me.deletion_due && (
        <section className="banner banner-warn stack" aria-labelledby="leaving">
          <h2 id="leaving">We delete your account on {moment(me.deletion_due)}</h2>
          <p>Until then everything works as before. After that nobody can bring it back.</p>
          <ActionForm action={keepAccount}>
            <button type="submit">Keep my account</button>
          </ActionForm>
        </section>
      )}

      <h2>Galleries with my contact details</h2>
      {me.galleries.length === 0 && <p>None. A gallery gets your details only when you ask it something and agree.</p>}
      {me.galleries.map((g) => (
        <section key={g.id} className="card stack" aria-label={g.gallery}>
          <h3>{g.slug ? <Link href={`/g/${g.slug}`}>{g.gallery}</Link> : g.gallery}</h3>
          <p>
            {[g.name, g.email, g.phone].filter(Boolean).join(" · ")}
            <br />
            <span className="hint">Since {day(g.since)}</span>
          </p>
          {g.withdrawn_at ? (
            <p>
              You took your details back on {day(g.withdrawn_at)}. {g.kept ? `The law makes the gallery keep your name and contact details with its ${g.kept.join(", ")}, until ${day(g.kept_until!)}. Everything else is deleted within two days.` : "They are deleted within two days."}
            </p>
          ) : (
            <>
              <ActionForm action={saveNews.bind(null, g.id)}>
                <div className="field">
                  <fieldset className="plain">
                    <legend>This gallery may send me news</legend>
                    <label className="check choice">
                      <input type="checkbox" name="email_marketing" value="yes" defaultChecked={g.email_marketing} /> By email
                    </label>
                    <label className="check choice">
                      <input type="checkbox" name="whatsapp_marketing" value="yes" defaultChecked={g.whatsapp_marketing} /> By WhatsApp
                    </label>
                  </fieldset>
                </div>
                <button className="button-quiet">Save</button>
              </ActionForm>
              {g.thread_id && (
                <p>
                  Something wrong? <Link href={`/me/messages/${g.thread_id}?correct=1`}>Ask {g.gallery} to correct it</Link>.
                </p>
              )}
              <details>
                <summary>Take my details back</summary>
                <ActionForm action={takeBack.bind(null, g.id)}>
                  <p>
                    {g.gallery} may no longer write to you or call you. Within two days we delete your details, your conversation and the gallery&apos;s notes about you from its records.
                    {g.kept && ` The law makes it keep your name and contact details with its ${g.kept.join(", ")}, until ${day(g.kept_until!)}.`}
                  </p>
                  <div className="field">
                    <label className="check choice">
                      <input type="checkbox" name="sure" value="yes" required /> I am sure. This cannot be undone.
                    </label>
                  </div>
                  <button className="button-quiet">Take my details back</button>
                </ActionForm>
              </details>
            </>
          )}
        </section>
      ))}

      <section className="card" aria-labelledby="emails">
        <h2 id="emails">Emails from Gallery OS</h2>
        <ActionForm action={saveMail}>
          <div className="field">
            <fieldset className="plain">
              <legend>Email me when</legend>
              {Object.entries(KINDS).map(([kind, label]) => (
                <label key={kind} className="check choice">
                  <input type="checkbox" name={kind} value="yes" defaultChecked={!me.mail.muted.includes(kind)} /> {label}
                </label>
              ))}
            </fieldset>
            <span className="hint">Sign-in codes, security notices, documents and decisions always come.</span>
          </div>
          <div className="field">
            <fieldset className="plain">
              <legend>Quiet hours</legend>
              <label className="check choice">
                <input type="checkbox" name="quiet" value="yes" defaultChecked={me.mail.quiet_from !== null} /> Hold reminders back at night
              </label>
              <label className="check choice">
                <input type="checkbox" name="quiet_all" value="yes" defaultChecked={me.mail.quiet_all} /> Hold messages back too
              </label>
            </fieldset>
          </div>
          <div className="field">
            <label htmlFor="quiet_from">From</label>
            <input id="quiet_from" name="quiet_from" type="time" defaultValue={me.mail.quiet_from ?? "21:00"} required />
          </div>
          <div className="field">
            <label htmlFor="quiet_until">Until</label>
            <input id="quiet_until" name="quiet_until" type="time" defaultValue={me.mail.quiet_until ?? "09:00"} required />
          </div>
          <div className="field">
            <label htmlFor="timezone">Time in</label>
            <select id="timezone" name="timezone" defaultValue={me.mail.timezone}>
              {Object.entries(TIMEZONES).map(([zone, label]) => (
                <option key={zone} value={zone}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <button type="submit">Save</button>
        </ActionForm>
      </section>

      <section className="card" aria-labelledby="feed">
        <h2 id="feed">My feed</h2>
        <ActionForm action={saveFeed}>
          <div className="field">
            <label className="check choice">
              <input type="checkbox" name="feed_history" value="yes" defaultChecked={me.feed_history} aria-describedby="feed-hint" /> Remember which posts I have seen
            </label>
            <span id="feed-hint" className="hint">
              Then new ones come first in your feed. We forget each after 14 days, and all of them at once when you switch this off.
            </span>
          </div>
          <button className="button-quiet">Save</button>
        </ActionForm>
      </section>

      <section className="card stack" aria-labelledby="data">
        <h2 id="data">My data</h2>
        <p>
          Everything we hold about you, as spreadsheets. We may ask for a new sign-in code first.
          <br />
          <a href="/me/privacy/download">Download my data</a>
        </p>
        <ActionForm action={rename}>
          <div className="field">
            <label htmlFor="name">My name</label>
            <input id="name" name="name" defaultValue={me.name} maxLength={100} autoComplete="name" aria-describedby="name-hint" required />
            <span id="name-hint" className="hint">
              People you work with at a gallery see it.
            </span>
          </div>
          <button className="button-quiet">Save</button>
        </ActionForm>
        <ChangeEmail now={me.email} />
        <p className="hint">
          Anything else, or not content with an answer? Send a <Link href="/help/complaint">complaint</Link> of the kind &quot;My personal data&quot;. What we do with data is in the <Link href="/legal/privacy">privacy notice</Link>.
        </p>
      </section>

      {!me.deletion_due && (
        <section className="card stack" aria-labelledby="delete">
          <h2 id="delete">Delete my account</h2>
          {me.works_at.length > 0 ? (
            <p>
              You still work at {me.works_at.join(", ")}. Ask an owner to end your access first. If you are the only owner, send us a <Link href="/help/complaint">complaint</Link> of the kind &quot;My personal data&quot;.
            </p>
          ) : (
            <>
              <p>We wait seven days, in case you change your mind. Then we delete your sign-in, saved works, boards, likes, follows and comments, and your details at every gallery above.</p>
              <p>What stays, because the law asks for it:</p>
              <ul>
                <li>Invoices, agreements and payouts, with your name and contact details, at the gallery that made them, for 8 years.</li>
                <li>Complaints you sent us, for 3 years after they are closed.</li>
                <li>Decisions about reported content.</li>
              </ul>
              <p>If you worked at a gallery, its records keep your name beside what you did there.</p>
              <ActionForm action={deleteAccount}>
                <div className="field">
                  <label className="check choice">
                    <input type="checkbox" name="sure" value="yes" required /> I want to delete my account {me.email}.
                  </label>
                </div>
                <button className="button-quiet">Delete my account</button>
              </ActionForm>
            </>
          )}
        </section>
      )}
    </div>
  );
}
