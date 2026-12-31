import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../../../lib/console";
import { when } from "../../../../../../lib/admin";
import { MINUTES, seen, STATES, type Grant } from "../../../../../../lib/support";
import { ActionForm } from "../../../../action-form";
import { allowSupport, endSupport } from "./actions";

export const metadata: Metadata = { title: "Support access · Gallery OS" };

/** §6.9, the gallery's side: the owner lets support in, sees what they opened and ends it. */
export default async function SupportAccessPage() {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("settings.access.manage")) redirect("/app/settings/security");
  const { grants } = await api<{ grants: Grant[] }>("/v1/support-grants", { tenant: gallery.id });
  const open = grants.filter((g) => ["requested", "granted", "active"].includes(g.state));
  const past = grants.filter((g) => !open.includes(g));
  return (
    <>
      <p className="hint">
        <Link href="/app/settings/security">Security</Link>
      </p>
      <h1>Support access</h1>
      <p>Gallery OS support cannot see your records unless you allow it. They can look but not change anything, only at what they asked for, and it ends by itself.</p>
      {open.map((g) => (
        <section key={g.id} className="card stack" aria-labelledby={g.id}>
          <h2 id={g.id}>{g.state === "requested" ? `${g.agent} from Gallery OS asks to look at your records` : `${g.agent} from Gallery OS can look at your records`}</h2>
          {g.emergency && <p className="banner banner-warn">Opened for a security incident by two members of Gallery OS staff, without asking you first.</p>}
          <dl className="facts">
            <dt>What</dt>
            <dd>{seen(g.scopes)}</dd>
            <dt>{g.ends_at ? "Until" : "How long"}</dt>
            <dd>{g.ends_at ? when(g.ends_at) : `${MINUTES[g.minutes]} from when you allow it`}</dd>
            <dt>Ticket</dt>
            <dd>{g.ticket}</dd>
            <dt>Reason</dt>
            <dd className="lines">{g.reason}</dd>
          </dl>
          {g.state === "requested" ? (
            <div className="row-actions">
              <ActionForm action={allowSupport.bind(null, g.id)}>
                <button type="submit">Allow</button>
              </ActionForm>
              <ActionForm action={endSupport.bind(null, g.id)}>
                <button type="submit" className="button-quiet">
                  Do not allow
                </button>
              </ActionForm>
            </div>
          ) : (
            <>
              <p>
                <Link href={`/app/settings/security/support/${g.id}`}>What they opened ({g.requests})</Link>
              </p>
              <ActionForm action={endSupport.bind(null, g.id)}>
                <button type="submit">End it now</button>
              </ActionForm>
            </>
          )}
        </section>
      ))}
      <h2>Before</h2>
      {past.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Who and why</th>
              <th scope="col">Asked</th>
              <th scope="col">State</th>
              <th scope="col">Opened</th>
            </tr>
          </thead>
          <tbody>
            {past.map((g) => (
              <tr key={g.id}>
                <td>
                  {g.agent}
                  <br />
                  <span className="hint">
                    {g.ticket}. {seen(g.scopes)}
                  </span>
                </td>
                <td data-label="Asked: ">{when(g.requested_at)}</td>
                <td data-label="State: ">
                  {STATES[g.state]}
                  {g.emergency && ", emergency"}
                </td>
                <td data-label="Opened: ">{g.starts_at ? <Link href={`/app/settings/security/support/${g.id}`}>{g.requests} requests</Link> : "Nothing"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">Nobody had access before.</p>
      )}
    </>
  );
}
