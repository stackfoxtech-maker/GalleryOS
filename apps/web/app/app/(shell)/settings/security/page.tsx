import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { when } from "../../inbox/enquiry";
import { endSession } from "./actions";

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

const PAST: Record<string, string> = {
  create: "added", update: "changed", delete: "deleted", issue: "issued", request: "asked for", approve: "approved", reject: "rejected", cancel: "withdrew",
  publish: "published", unpublish: "unpublished", archive: "archived", restore: "restored", merge: "merged", record: "recorded", refund: "refunded", extend: "extended", release: "released",
};
/** Said in full where "verb thing" is not clear; the rest are built, like "issued invoice". */
const WORDS: Record<string, string> = {
  "artwork.price": "changed the price of",
  "edition.price": "changed the price of a copy",
  "member.update": "changed the access of",
  "invitation.create": "invited",
  "invitation.resend": "invited again",
  "invitation.revoke": "withdrew the invitation of",
  "invitation.accept": "accepted the invitation",
  "approval.approve": "approved a request",
  "approval.reject": "rejected a request",
  "approval.cancel": "withdrew a request",
  "session.start": "signed in",
  "session.end": "ended a session",
  "export.create": "allowed an export",
  "export.download": "downloaded an export",
  "export.tax": "downloaded the tax or accounting files of",
  "export.report": "downloaded a report of",
  "integration.connect": "connected Razorpay",
  "integration.webhook_secret": "made a new webhook secret for Razorpay",
  "integration.disconnect": "disconnected Razorpay",
  "payment_link.create": "made a payment link for invoice",
  "payment_link.cancel": "cancelled the payment link of invoice",
  "payment.online": "received an online payment",
  "provider_item.resolve": "cleared a line of the Razorpay report",
  "tax_period.lock": "locked a tax month of",
  "export.audit_log": "downloaded this log",
  "import.upload": "uploaded a file to import",
  "import.run": "imported a file",
  "import.undo": "undid an import",
  "consignment.send": "sent for signature agreement",
  "consignment.sign": "signed agreement",
  "consignment.decline": "declined agreement",
  "consignment.take_back": "took back agreement",
  "consignment.discard": "deleted a draft agreement",
  "consignment.replace": "replaced agreement",
  "consignment.end": "ended agreement",
  "payout.prepare": "prepared statement",
  "payout.release": "released the payout of statement",
  "payout.paid": "recorded the payment of statement",
  "payout.cancel": "cancelled statement",
  "payout.hold": "held the payout for",
  "payout.unhold": "ended the hold on the payout for",
  "payout.bank_details": "approved the bank details of",
  "challan.create": "made challan",
  "challan.receive": "recorded works back on challan",
  "challan.update": "changed the transport of challan",
  "challan.cancel": "cancelled challan",
  "movement.record": "moved",
  "movement.deliver": "delivered to the buyer",
  "tenant.update": "changed the gallery's details",
  "tenant.create": "created the gallery",
  "support.allow": "let Gallery OS support look at the records",
  "support.decline": "did not let Gallery OS support in",
  "support.end": "ended the access of Gallery OS support",
};
function words(action: string) {
  const [thing = "", verb = ""] = action.replaceAll("_", " ").split(".");
  return WORDS[action] ?? (PAST[verb] ? `${PAST[verb]} ${thing}` : `${thing}: ${verb}`);
}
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
