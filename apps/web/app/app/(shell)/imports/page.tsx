import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { when } from "../inbox/enquiry";
import { uploadImport } from "./actions";

export const metadata: Metadata = { title: "Import · Gallery OS" };

interface Row {
  id: string;
  kind: "works" | "contacts";
  file_name: string;
  status: "new" | "done" | "undone";
  created_count: number;
  failed_count: number;
  kept_count: number | null;
  created_at: string;
  by: string;
}

/** S-INV-06: bring in works or contacts from a spreadsheet, and every import so far. */
export default async function ImportsPage() {
  const { gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  if (!gallery || !(can("inventory.import.run") || can("crm.contact.write"))) redirect("/app");
  const { imports } = await api<{ imports: Row[] }>("/v1/imports", { tenant: gallery.id });

  const upload = (kind: Row["kind"], title: string, columns: string) => (
    <section className="card stack" aria-labelledby={kind}>
      <h2 id={kind}>{title}</h2>
      <p className="hint">{columns}</p>
      <ActionForm action={uploadImport.bind(null, kind)}>
        <div className="field">
          <label htmlFor={`file-${kind}`}>CSV file</label>
          <input id={`file-${kind}`} name="file" type="file" accept=".csv,text/csv" required />
        </div>
        <button type="submit">Upload and check</button>
      </ActionForm>
    </section>
  );

  return (
    <>
      <h1>Import</h1>
      <p>Nothing is added until you have seen what the file would do. In Excel, save as &quot;CSV UTF-8&quot; first. Up to 2,000 rows a file.</p>
      {can("inventory.import.run") && upload("works", "Works", "Needs at least the title and artist. Sizes, prices, year, medium, edition and more are matched by column name.")}
      {can("crm.contact.write") && upload("contacts", "Contacts", "Needs at least a name. Email, phone, kind, tags and interests are matched by column name.")}
      <h2>Past imports</h2>
      {imports.length === 0 ? (
        <p className="hint">None yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">File</th>
              <th scope="col">Result</th>
              <th scope="col">When</th>
            </tr>
          </thead>
          <tbody>
            {imports.map((i) => (
              <tr key={i.id}>
                <td>
                  <Link href={`/app/imports/${i.id}`}>{i.file_name}</Link> <span className="hint">{i.kind}</span>
                </td>
                <td>
                  {i.status === "new" && "Not imported yet"}
                  {i.status === "done" && `${i.created_count} added${i.failed_count ? `, ${i.failed_count} left out` : ""}`}
                  {i.status === "undone" && `Undone${i.kept_count ? `, ${i.kept_count} kept` : ""}`}
                </td>
                <td>
                  {when(i.created_at)}, {i.by}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
