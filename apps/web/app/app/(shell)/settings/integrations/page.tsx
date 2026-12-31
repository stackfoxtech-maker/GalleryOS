import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { checkRazorpay, connectRazorpay, disconnectRazorpay, newWebhookSecret } from "./actions";

export const metadata: Metadata = { title: "Integrations · Gallery OS" };

interface Integrations {
  razorpay: {
    id: string;
    key_id: string;
    test: boolean;
    state: "healthy" | "degraded" | "expired";
    connected_at: string;
    connected_by: string;
    last_ok_at: string | null;
    last_error: string | null;
    last_error_at: string | null;
    has_webhook: boolean;
    last_event_at: string | null;
    bad_signature_at: string | null;
    reconciled_to: string | null;
    log: { id: string; ok: boolean; what: string; at: string }[];
  } | null;
  email: { configured: boolean; last_sent_at: string | null; waiting: number; failing: number };
}

const STATE = { healthy: "Working", degraded: "Having trouble", expired: "Razorpay refuses the keys. Disconnect, then connect with new ones" };
const moment = (at: string) => new Date(at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** S-SET-04: the gallery's own payment account, and how email and signing are doing. */
export default async function IntegrationsPage() {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("settings.integration.manage")) redirect("/app");
  const { razorpay: r, email } = await api<Integrations>("/v1/integrations", { tenant: gallery.id });

  return (
    <>
      <h1>Integrations</h1>
      <section className="card stack" aria-labelledby="razorpay">
        <h2 id="razorpay">Online payments: Razorpay</h2>
        {!r ? (
          <>
            <p>Buyers pay invoices by UPI, card or net banking. The money goes to your own Razorpay account, never through Gallery OS.</p>
            <ActionForm action={connectRazorpay}>
              <div className="field">
                <label htmlFor="key_id">Key id</label>
                <input id="key_id" name="key_id" autoComplete="off" spellCheck={false} aria-describedby="keys-hint" required />
              </div>
              <div className="field">
                <label htmlFor="key_secret">Key secret</label>
                <input id="key_secret" name="key_secret" type="password" autoComplete="off" required />
              </div>
              <p id="keys-hint" className="hint">
                In Razorpay: Account &amp; Settings, API keys. The secret is stored encrypted and never shown again.
              </p>
              <button type="submit">Connect</button>
            </ActionForm>
          </>
        ) : (
          <>
            {r.test && <p className="banner banner-warn">These are test keys: no money moves. Test payments still get receipts and count in the books, so use them in a trial gallery only.</p>}
            <dl className="facts">
              <dt>State</dt>
              <dd className={r.state === "healthy" ? undefined : "error"}>{STATE[r.state]}</dd>
              <dt>Key id</dt>
              <dd className="wrap">{r.key_id}</dd>
              <dt>Connected</dt>
              <dd>
                {moment(r.connected_at)} by {r.connected_by}
              </dd>
              {r.last_ok_at && (
                <>
                  <dt>Last answer</dt>
                  <dd>{moment(r.last_ok_at)}</dd>
                </>
              )}
              {r.last_error && (
                <>
                  <dt>Last trouble</dt>
                  <dd>
                    {r.last_error}, {moment(r.last_error_at!)}
                  </dd>
                </>
              )}
              <dt>Last message</dt>
              <dd>{r.last_event_at ? moment(r.last_event_at) : "None yet"}</dd>
            </dl>
            <h3>Messages from Razorpay</h3>
            {r.bad_signature_at && <p className="error">A message with a wrong signature came on {moment(r.bad_signature_at)}. Check that the secret in Razorpay is the newest one from here.</p>}
            <p>Razorpay tells Gallery OS at once when a buyer pays. Without this a payment shows up within the hour. In Razorpay, under Account &amp; Settings, Webhooks, add one with:</p>
            <dl className="facts">
              <dt>URL</dt>
              <dd className="wrap">
                <code>{`${process.env.API_URL}/v1/webhooks/razorpay/${r.id}`}</code>
              </dd>
              <dt>Events</dt>
              <dd>payment_link.paid, payment_link.cancelled, payment_link.expired, refund.processed, refund.failed</dd>
              <dt>Secret</dt>
              <dd>{r.has_webhook ? "Made. Make a new one if it is lost; the old one then stops working." : "Not made yet"}</dd>
            </dl>
            <ActionForm action={newWebhookSecret}>
              <button type="submit" className="button-quiet">
                Make a {r.has_webhook ? "new " : ""}secret
              </button>
            </ActionForm>
            <h3>Reconciliation</h3>
            <p>Every day the settlement report is compared with your payments. What does not match shows under Payments.</p>
            <ActionForm action={checkRazorpay}>
              <button type="submit" className="button-quiet">
                Check now
              </button>
            </ActionForm>
            <details>
              <summary>Log</summary>
              <table>
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">What</th>
                  </tr>
                </thead>
                <tbody>
                  {r.log.map((l) => (
                    <tr key={l.id}>
                      <td>{moment(l.at)}</td>
                      <td className={l.ok ? undefined : "error"}>{l.what}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
            <details>
              <summary>Disconnect</summary>
              <ActionForm action={disconnectRazorpay}>
                <p>Open payment links are cancelled and the keys are deleted here. Then delete the API key and the webhook in Razorpay too: only you can withdraw them there.</p>
                <div className="choices field">
                  <label>
                    <input type="checkbox" name="sure" value="yes" /> Disconnect Razorpay
                  </label>
                </div>
                <button type="submit" className="button-quiet">
                  Disconnect
                </button>
              </ActionForm>
            </details>
          </>
        )}
      </section>
      <section className="card" aria-labelledby="email">
        <h2 id="email">Email</h2>
        <p className={email.configured && !email.failing ? undefined : "error"}>
          {!email.configured ? "Not set up on this server. Emails wait until it is." : email.failing ? `${email.failing} could not be sent yet. They are tried again.` : "Working"}
        </p>
        <p className="hint">
          Sent by Gallery OS. {email.last_sent_at ? `Last sent ${moment(email.last_sent_at)}.` : "None sent yet."} {email.waiting > 0 && `Waiting: ${email.waiting}.`}
        </p>
      </section>
      <section className="card" aria-labelledby="signing">
        <h2 id="signing">Signing</h2>
        <p>Working</p>
        <p className="hint">Artists sign agreements by a link in an email. No other provider is connected.</p>
      </section>
    </>
  );
}
