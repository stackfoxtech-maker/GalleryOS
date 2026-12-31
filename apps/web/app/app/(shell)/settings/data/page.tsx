import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { AskApproval } from "../../approvals/ask";
import { when } from "../../inbox/enquiry";
import { createExport } from "./actions";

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
}

const KINDS: Record<Kind, { title: string; about: string; needs: string; ask?: "inventory_export" | "contact_export" }> = {
  full: { title: "Everything", about: "All records as CSV and JSON in one zip, with attached files, links to the original images, and a description of every table and column. It opens without Gallery OS.", needs: "data.export.full" },
  inventory: { title: "Inventory", about: "One spreadsheet of works. It can be imported into another gallery.", needs: "inventory.export.run", ask: "inventory_export" },
  contacts: { title: "Contacts", about: "One spreadsheet of the contacts you can see.", needs: "crm.contact.export", ask: "contact_export" },
};

/** S-SET-07: bring data in, and take all of it out. */
export default async function DataPage() {
  const { user, gallery } = await getContext();
  if (!gallery) redirect("/app");
  const { exports } = await api<{ exports: Export[] }>("/v1/exports", { tenant: gallery.id });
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
      <h2>Exports</h2>
      {exports.length === 0 ? (
        <p className="hint">None yet. Each one can be downloaded for a day, and only by the person who asked.</p>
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
                  {e.by}, {when(e.created_at)}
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
