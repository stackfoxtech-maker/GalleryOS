import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { AskApproval } from "../../approvals/ask";
import { when } from "../../inbox/enquiry";
import { createExport, setContacts, setCopies } from "./actions";

export const metadata: Metadata = { title: "Import and export · Gallery OS" };

type Kind = "full" | "inventory" | "contacts";
interface Export {
  id: string;
  kind: Kind;
  created_at: string;
  expires_at: string;
  expired: boolean;
  downloads: number;
  row_counts: Record<string, number> | null;
  by: string;
  mine: boolean;
  scheduled: boolean;
}
interface Rules {
  copies: "week" | "month" | null;
  next_copy_on: string | null;
  copies_for: string | null;
  contacts_years: number | null;
  contacts_from: string | null;
  quiet: { years: number; contacts: number }[];
}

const KINDS: Record<Kind, { title: string; about: string; needs: string; ask?: "inventory_export" | "contact_export" }> = {
  full: { title: "Everything", about: "All records as CSV and JSON in one zip, with attached files, links to the original images, and a description of every table and column. It opens without Gallery OS.", needs: "data.export.full" },
  inventory: { title: "Inventory", about: "One spreadsheet of works. It can be imported into another gallery.", needs: "inventory.export.run", ask: "inventory_export" },
  contacts: { title: "Contacts", about: "One spreadsheet of the contacts you can see.", needs: "crm.contact.export", ask: "contact_export" },
};

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "UTC" });

/** S-SET-07: bring data in, and take all of it out. */
export default async function DataPage() {
  const { user, gallery } = await getContext();
  if (!gallery) redirect("/app");
  const [{ exports }, rules] = await Promise.all([
    api<{ exports: Export[] }>("/v1/exports", { tenant: gallery.id }),
    gallery.permissions.includes("data.export.full") ? api<Rules>("/v1/exports/rules", { tenant: gallery.id }) : null,
  ]);
  const kinds = (Object.keys(KINDS) as Kind[]).filter((k) => gallery.permissions.includes(KINDS[k].needs) || gallery.may_request.includes(KINDS[k].ask ?? ""));

  return (
    <>
      <h1>Import and export</h1>
      {(gallery.permissions.includes("inventory.import.run") || gallery.permissions.includes("crm.contact.write")) && (
        <p>
          <Link href="/app/imports">Import works or contacts from a spreadsheet</Link>, or see past imports.
        </p>
      )}
      {kinds.map((k) => (
        <section className="card stack" key={k} aria-labelledby={k}>
          <h2 id={k}>{KINDS[k].title}</h2>
          <p>{KINDS[k].about}</p>
          {gallery.permissions.includes(KINDS[k].needs) ? (
            <ActionForm action={createExport.bind(null, k)}>
              <button type="submit">Export {KINDS[k].title.toLowerCase()}</button>
            </ActionForm>
          ) : (
            <AskApproval action={KINDS[k].ask!} entityId={user.id} label={`Ask to export ${KINDS[k].title.toLowerCase()}`} />
          )}
        </section>
      ))}
      {rules && (
        <>
          <section className="card stack" aria-labelledby="copies">
            <h2 id="copies">Regular copies</h2>
            <p>
              We make a copy of everything and email {(rules.copies && rules.copies_for) || "you"} when it is ready. It can be downloaded for seven days, with a new sign-in code.
              {rules.next_copy_on && ` The next one: ${day(rules.next_copy_on)}.`}
            </p>
            <ActionForm action={setCopies}>
              <div className="field">
                <label htmlFor="every">Make a copy</label>
                <select id="every" name="every" defaultValue={rules.copies ?? ""} key={rules.copies}>
                  <option value="">Never</option>
                  <option value="week">Every week</option>
                  <option value="month">Every month</option>
                </select>
              </div>
              <button type="submit">Save</button>
            </ActionForm>
          </section>
          <section className="card stack" aria-labelledby="keep">
            <h2 id="keep">How long contacts are kept</h2>
            <p>
              Personal details should not stay longer than you need them. Contacts with whom nothing happened for the time you choose are deleted, with their conversations and notes. Contacts stay while they have invoices, agreements or payouts
              that the law makes you keep, something is still open with them, or they agreed to get news.
              {rules.contacts_from && ` Deleting starts on ${day(rules.contacts_from)} and cannot be undone.`}
            </p>
            <ActionForm action={setContacts}>
              <div className="field">
                <label htmlFor="years">Delete contacts after</label>
                <select id="years" name="years" defaultValue={rules.contacts_years ?? ""} key={rules.contacts_years} aria-describedby="years-hint">
                  <option value="">Never</option>
                  {rules.quiet.map((q) => (
                    <option key={q.years} value={q.years}>
                      {q.years === 1 ? "1 year" : `${q.years} years`} ({q.contacts} now)
                    </option>
                  ))}
                </select>
                <span id="years-hint" className="hint">
                  In brackets: how many contacts it would delete today. Deleting starts seven days after you choose.
                </span>
              </div>
              <button type="submit">Save</button>
            </ActionForm>
          </section>
        </>
      )}
      <h2>Exports</h2>
      {exports.length === 0 ? (
        <p className="hint">None yet. Each one can be downloaded for a day (a regular copy for a week), and only by the person it was made for.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">What</th>
              <th scope="col">Asked by</th>
              <th scope="col">Rows</th>
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {exports.map((e) => (
              <tr key={e.id}>
                <td>{KINDS[e.kind].title}</td>
                <td>
                  {e.scheduled ? `Regular copy for ${e.by}` : e.by}, {when(e.created_at)}
                </td>
                <td>{e.row_counts ? Object.values(e.row_counts).reduce((a, b) => a + b, 0) : "Not downloaded"}</td>
                <td>
                  {e.expired ? (
                    "Expired"
                  ) : e.mine ? (
                    <a href={`/app/settings/data/${e.id}`} download>
                      Download
                    </a>
                  ) : (
                    "Ready"
                  )}
                  {!e.expired && <span className="hint"> until {when(e.expires_at)}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
