import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, staff, when } from "../../../../lib/admin";
import { ActionForm } from "../../../app/action-form";
import { MINUTES, SCOPES } from "../../../../lib/support";
import { setSuspended } from "../../actions";
import { askAccess } from "../../support/actions";
import type { FlagState } from "../../system/page";
import { setFlag } from "../../system/actions";
import { LEVELS, STATUS, type Tenant } from "../tenant";

export const metadata: Metadata = { title: "Gallery · Admin" };

interface Detail extends Tenant {
  owners: { display_name: string; email: string | null; phone: string | null }[];
  history: { action: string; at: string; reason: string | null; by: string | null }[];
}

const WORDS: Record<string, string> = {
  "tenant.suspend": "Suspended",
  "tenant.restore": "Restored",
  "verification.approved": "Approved",
  "verification.first_approval": "First approval",
  "verification.more_info": "Asked for more",
  "verification.rejected": "Not approved",
  "verification.split": "Claim given its own listing",
  "verification.reversed": "Transfer of a listing reversed",
  "support.ask": "Support asked for access",
  "support.ask_emergency": "Support asked for emergency access",
  "support.emergency": "Emergency access confirmed",
  "support.end": "Support access ended by staff",
};

/** S-ADM-01 one gallery: its account and how it is doing, no business records. */
export default async function TenantPage({ params }: { params: Promise<{ id: string }> }) {
  const [g, me] = await Promise.all([adminApi<Detail>(`/tenants/${encodeURIComponent((await params).id)}`), staff()]);
  const suspended = g.status === "suspended";
  const flags = me.roles.includes("PSA") ? (await adminApi<{ flags: FlagState[] }>("/system/flags")).flags.filter((f) => f.flag !== "new_galleries") : [];
  return (
    <>
      <p className="hint">
        <Link href="/admin/tenants">Galleries</Link>
      </p>
      <h1>{g.name}</h1>
      <section className="card stack" aria-labelledby="account">
        <h2 id="account">Account</h2>
        <dl className="facts">
          <dt>Status</dt>
          <dd>{STATUS[g.status]}</dd>
          <dt>Since</dt>
          <dd>{when(g.created_at)}</dd>
          <dt>Public profile</dt>
          <dd>{g.profile_state === "published" ? <Link href={`/g/${g.profile_slug}`}>Public</Link> : (g.profile_state?.replace("_", " ") ?? "Not started")}</dd>
          <dt>Level</dt>
          <dd>{LEVELS[g.verification_level]}</dd>
          <dt>People</dt>
          <dd>{g.members}</dd>
          <dt>Works</dt>
          <dd>
            {g.works}, {g.public_works} public
          </dd>
          <dt>Last active</dt>
          <dd>{g.last_active ? when(g.last_active) : "Never"}</dd>
          <dt>To set up</dt>
          <dd>{g.setup.join(", ") || "Done"}</dd>
          <dt>Emails that failed</dt>
          <dd>{g.failed_emails}</dd>
        </dl>
      </section>
      <section className="card stack" aria-labelledby="owners">
        <h2 id="owners">Owners</h2>
        <ul className="plain-list">
          {g.owners.map((o, i) => (
            <li key={i}>
              {o.display_name}
              {o.email && (
                <>
                  , <a href={`mailto:${o.email}`}>{o.email}</a>
                </>
              )}
              {o.phone && `, ${o.phone}`}
            </li>
          ))}
        </ul>
      </section>
      {me.roles.some((r) => r === "SUP" || r === "PSA") && g.status !== "closed" && (
        <section className="card stack" aria-labelledby="support">
          <h2 id="support">Ask for support access</h2>
          <p>An owner of the gallery has to allow it. You can then look, but not change anything, at what you tick here. Ask for as little as the ticket needs.</p>
          <ActionForm action={askAccess.bind(null, g.id)}>
            <fieldset className="plain">
              <legend>What you need to see</legend>
              <div className="choices">
                {Object.entries(SCOPES).map(([key, label]) => (
                  <label key={key}>
                    <input type="checkbox" name="scopes" value={key} /> {label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="field">
              <label htmlFor="minutes">How long</label>
              <select id="minutes" name="minutes" defaultValue={60}>
                {Object.entries(MINUTES).map(([m, label]) => (
                  <option key={m} value={m}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ticket">Ticket</label>
              <input id="ticket" name="ticket" maxLength={100} required />
            </div>
            <div className="field">
              <label htmlFor="why">Reason, as the owners will read it</label>
              <textarea id="why" name="reason" rows={3} maxLength={1000} required />
            </div>
            <label className="check">
              <input type="checkbox" name="emergency" value="yes" /> Emergency, for a security incident only: another member of staff confirms instead of the owner, and the owners are told
            </label>
            <button type="submit">Ask</button>
          </ActionForm>
        </section>
      )}
      {me.roles.includes("PSA") && g.status !== "closed" && (
        <section className="card stack" aria-labelledby="suspend">
          <h2 id="suspend">{suspended ? "Restore" : "Suspend"}</h2>
          <p>
            {suspended
              ? `Suspended: ${g.status_reason ?? "no reason given"}`
              : "Its public pages go offline and its people can look at records but not change them. The owners get the reason by email."}
          </p>
          <ActionForm action={setSuspended.bind(null, g.id, !suspended)}>
            <div className="field">
              <label htmlFor="reason">{suspended ? "Note to the owners" : "Reason, as the owners will read it"}</label>
              <textarea id="reason" name="reason" rows={3} maxLength={1000} required />
            </div>
            <button type="submit">{suspended ? "Restore the gallery" : "Suspend the gallery"}</button>
          </ActionForm>
        </section>
      )}
      {flags.length > 0 && (
        <section className="card stack" aria-labelledby="switches">
          <h2 id="switches">Switches</h2>
          {flags.map((f) => {
            const own = f.galleries.find((x) => x.tenant_id === g.id);
            return (
              <details key={f.flag}>
                <summary>
                  {f.label}: {f.value === "stopped" ? "stopped for everyone" : own ? `${own.value} for this gallery` : `as for everyone (${f.value})`}
                </summary>
                <p className="hint">
                  When off: {f.stops} {f.value === "stopped" && "It is stopped for everyone now, whatever is set here."}
                </p>
                <ActionForm action={setFlag.bind(null, f.flag, g.id)}>
                  <div className="field">
                    <label htmlFor={`${f.flag}-value`}>{f.label}</label>
                    <select id={`${f.flag}-value`} name="value" defaultValue={own?.value ?? "default"}>
                      <option value="default">As for everyone</option>
                      <option value="on">On</option>
                      <option value="off">Off</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor={`${f.flag}-note`}>Why</label>
                    <input id={`${f.flag}-note`} name="note" maxLength={500} required />
                  </div>
                  <button type="submit">Set</button>
                </ActionForm>
              </details>
            );
          })}
        </section>
      )}
      <section aria-labelledby="history">
        <h2 id="history">History</h2>
        {g.history.length ? (
          <ul className="timeline">
            {g.history.map((h, i) => (
              <li key={i}>
                <strong>{WORDS[h.action] ?? h.action}</strong>{" "}
                <span className="hint">
                  {when(h.at)}
                  {h.by && `, ${h.by}`}
                </span>
                {h.reason && <p className="lines">{h.reason}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">Nothing yet.</p>
        )}
      </section>
    </>
  );
}
