import type { Metadata } from "next";
import Link from "next/link";
import { GRIEVANCES } from "../../../../lib/moderation";
import { ActionForm } from "../../../app/action-form";
import { sendComplaint } from "../actions";

export const metadata: Metadata = { title: "Send a complaint · Gallery OS", description: "Complaints, takedown requests and court orders. No account needed." };

/** S-PUB-23: the grievance ticket and the takedown request, without an account. */
export default async function ComplaintPage({ searchParams }: { searchParams: Promise<{ kind?: string; page?: string }> }) {
  const { kind, page } = await searchParams;
  return (
    <main id="main" className="narrow" tabIndex={-1}>
      <h1>Send a complaint</h1>
      <p>You get a ticket number and an email with the date by which we answer.</p>
      <ActionForm action={sendComplaint}>
        <div className="field">
          <fieldset className="plain">
            <legend>What is it about?</legend>
            {Object.entries(GRIEVANCES).map(([value, g]) => (
              <label key={value} className="check choice">
                <input type="radio" name="kind" value={value} defaultChecked={value === kind} required />
                <span>
                  {g.label} <span className="hint">· {g.time}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </div>
        <div className="field">
          <label htmlFor="url">Address of the page</label>
          <input id="url" name="url" inputMode="url" maxLength={500} defaultValue={typeof page === "string" ? page : undefined} aria-describedby="url-hint" />
          <p id="url-hint" className="hint">
            Open the page and copy its address from your browser. We need it for pictures, copyright and content against the law.
          </p>
        </div>
        <div className="field">
          <label htmlFor="body">What happened</label>
          <textarea id="body" name="body" rows={7} maxLength={5000} required aria-describedby="body-hint" />
          <p id="body-hint" className="hint">
            For copyright: what the original is, and why the right is yours or whom you act for. For an order: the court or office, the number and the date.
          </p>
        </div>
        <div className="field">
          <label htmlFor="name">Your name</label>
          <input id="name" name="name" autoComplete="name" maxLength={120} required />
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" maxLength={254} required />
        </div>
        <div className="field">
          <label htmlFor="phone">Phone (optional)</label>
          <input id="phone" name="phone" type="tel" autoComplete="tel" maxLength={30} />
        </div>
        <div className="field">
          <label className="check">
            <input type="checkbox" name="declared" /> For copyright: what I say is true, and I own the rights or act for the owner.
          </label>
        </div>
        <button type="submit">Send</button>
      </ActionForm>
      <p className="hint">
        We use these details only to answer you. See the <Link href="/legal/privacy">privacy notice</Link>.
      </p>
    </main>
  );
}
