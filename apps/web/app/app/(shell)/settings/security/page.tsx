import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { words } from "../../../../../lib/audit";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { when } from "../../inbox/enquiry";
import { endSession, setAlerts } from "./actions";

export const metadata: Metadata = { title: "Security · Gallery OS" };

interface Session {
  id: string;
  device: string;
  created_at: string;
  last_seen: string;
  person: string;
  mine: boolean;
  current: boolean;
}
interface Entry {
  id: string;
  at: string;
  action: string;
  about: string | null;
  diff: Record<string, unknown> | null;
  person: string | null;
}
interface Log {
  alerts: string[];
  entries: Entry[];
  next: string | null;
  people: { id: string; display_name: string }[];
}

const TOPICS = {
  prices: "Prices",
  access: "People and roles",
  sign_ins: "Sign-ins",
  exports: "Exports",
  approvals: "Approvals",
  inventory: "Inventory",
  people: "Contacts and enquiries",
  sales: "Holds, invoices and payments",
  consignments: "Consignments and movements",
  payouts: "Payouts and bank details",
  settings: "Settings",
};

const ALERTS = {
  bank: "Bank details approved, or online payments connected or disconnected",
  access: "Someone invited, a role changed, or support let in",
  exports: "Data, reports or tax files downloaded",
  prices: "Prices changed",
};

const rupees = (v: unknown) => (typeof v === "number" ? `₹${(v / 100).toLocaleString("en-IN")}` : "none");

function Details({ entry: { action, diff } }: { entry: Entry }) {
  if (!diff) return null;
  if (action === "artwork.price" && "to" in diff) return <> {`${rupees(diff.from)} → ${rupees(diff.to)}`}</>;
  if (action === "session.start") return <> {`on ${String(diff.device)}${diff.new_device ? ", a new device" : ""}`}</>;
  return (
    <details>
      <summary>Details</summary>
      <pre className="hint" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        {JSON.stringify(diff, null, 1)}
      </pre>
    </details>
  );
}

/** S-SET-06: signed-in devices for everyone; for owners also the gallery's devices and who did what. */
export default async function SecurityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { gallery } = await getContext();
  if (!gallery) redirect("/app");
  const { topic, person, from, to, before } = await searchParams;
  const query = new URLSearchParams(Object.entries({ topic, person, from, to }).filter((e): e is [string, string] => Boolean(e[1])));
  const tenant = { tenant: gallery.id };
  const canRead = gallery.permissions.includes("audit.log.read");
  let refused: string | null = null;
  const [{ sessions }, log] = await Promise.all([
    api<{ sessions: Session[] }>("/v1/sessions", tenant),
    canRead
      ? api<Log>(`/v1/audit?${query}${before ? `&before=${encodeURIComponent(before)}` : ""}`, tenant).catch((e: unknown) => {
          if (!(e instanceof ApiError) || e.status !== 400) throw e;
          refused = e.message;
          return null;
        })
      : null,
  ]);

  return (
    <>
      <h1>Security</h1>
      <h2>Second step at sign-in</h2>
      <p>
        {gallery.second_factor.on
          ? "On: signing in also asks for a code from your authenticator app. "
          : "Off: whoever can read your email can sign in as you. We advise a code from an authenticator app as well. "}
        <Link href="/app/second-factor">{gallery.second_factor.on ? "See or change your devices" : "Set it up"}</Link>
      </p>
      <h2>Signed-in devices</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Device</th>
            <th scope="col">Who</th>
            <th scope="col">Last used</th>
            <th scope="col">
              <span className="visually-hidden">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((s) => (
            <tr key={s.id}>
              <td>{s.device}</td>
              <td>{s.mine ? "You" : s.person}</td>
              <td>{when(s.last_seen)}</td>
              <td>
                {s.current ? (
                  "This device"
                ) : (
                  <ActionForm action={endSession.bind(null, s.id)}>
                    <button type="submit" className="button-quiet">
                      Sign out
                    </button>
                  </ActionForm>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">Owners get an email when someone signs in on a device they have not used before.</p>
      {gallery.permissions.includes("settings.access.manage") && (
        <p>
          <Link href="/app/settings/security/support">Access by Gallery OS support</Link>
        </p>
      )}
      {log && (
        <>
          <h2>Email alerts</h2>
          <ActionForm action={setAlerts} className="card" key={log.alerts.join()}>
            <fieldset className="field">
              <legend>Email the owners about</legend>
              {Object.entries(ALERTS).map(([kind, label]) => (
                <label key={kind} className="check choice">
                  <input type="checkbox" name="kinds" value={kind} defaultChecked={log.alerts.includes(kind)} /> {label}
                </label>
              ))}
            </fieldset>
            <p className="hint">What happens within five minutes comes in one email. A change to these alerts is always emailed.</p>
            <button type="submit">Save</button>
          </ActionForm>
        </>
      )}
      {canRead && (
        <>
          <h2>Who did what</h2>
          <form className="filters">
            <label htmlFor="topic" className="visually-hidden">
              About
            </label>
            <select id="topic" name="topic" defaultValue={topic ?? ""}>
              <option value="">Everything</option>
              {Object.entries(TOPICS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <label htmlFor="person" className="visually-hidden">
              Person
            </label>
            <select id="person" name="person" defaultValue={person ?? ""}>
              <option value="">Anyone</option>
              {log?.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.display_name}
                </option>
              ))}
            </select>
            <label htmlFor="from" className="visually-hidden">
              From
            </label>
            <input id="from" name="from" type="date" defaultValue={from} style={{ flex: "0 1 10rem" }} />
            <label htmlFor="to" className="visually-hidden">
              To
            </label>
            <input id="to" name="to" type="date" defaultValue={to} style={{ flex: "0 1 10rem" }} />
            <button type="submit" className="button-quiet">
              Show
            </button>
          </form>
          {refused && <p className="error">{refused}</p>}
          {log?.entries.length === 0 && <p className="hint">Nothing matches.</p>}
          {log && log.entries.length > 0 && (
            <>
              <table>
                <thead>
                  <tr>
                    <th scope="col">When</th>
                    <th scope="col">What</th>
                  </tr>
                </thead>
                <tbody>
                  {log.entries.map((e) => (
                    <tr key={e.id}>
                      <td>{when(e.at)}</td>
                      <td>
                        <strong>{e.person ?? "Gallery OS"}</strong> {words(e.action)} {e.about}
                        <Details entry={e} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="row-actions">
                {log.next && <Link href={`/app/settings/security?${new URLSearchParams({ ...Object.fromEntries(query), before: log.next })}`}>Earlier</Link>}
                <a href={`/app/settings/security/log.csv?${query}`}>Download as CSV</a>
              </p>
            </>
          )}
        </>
      )}
    </>
  );
}
