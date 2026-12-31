import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { runImport, saveMapping, undoImport } from "../actions";
import { MatchImages, type Wanted } from "./match-images";

export const metadata: Metadata = { title: "Import · Gallery OS" };

interface Import {
  id: string;
  kind: "works" | "contacts";
  file_name: string;
  columns: string[];
  mapping: Record<string, number>;
  options: { unit: string; status: string };
  status: "new" | "done" | "undone";
  fields: { key: string; label: string; required?: boolean }[];
  created_count: number;
  failed_count: number;
  kept_count: number | null;
  images: Wanted[];
  rows: number;
  sample: string[][];
  check?: { ready: number; new_artists: string[]; failed: { row: number; error: string }[]; failed_count: number };
}

/** S-INV-06: match the columns, look at the dry run, import, and undo. */
export default async function ImportPage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  if (!gallery) redirect("/app");
  let i: Import;
  try {
    i = await api(`/v1/imports/${encodeURIComponent((await params).id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && [400, 403, 404].includes(e.status)) notFound();
    throw e;
  }
  const what = (n: number) => `${n} ${i.kind === "works" ? (n === 1 ? "work" : "works") : n === 1 ? "contact" : "contacts"}`;
  const left = i.check?.failed_count ?? i.failed_count;
  const download = left > 0 && (
    <p>
      <a href={`/app/imports/${i.id}/failed`}>
        Download the {left} {left === 1 ? "row" : "rows"} to fix
      </a>
    </p>
  );

  return (
    <>
      <p className="hint">
        <Link href="/app/imports">Import</Link>
      </p>
      <h1>{i.file_name}</h1>
      {i.check ? (
        <>
          <section className="card stack" aria-labelledby="result">
            <h2 id="result">What this would do</h2>
            <p>
              <strong>{what(i.check.ready)}</strong> of {i.rows} would be added.
              {i.check.new_artists.length > 0 &&
                ` New artists: ${i.check.new_artists.slice(0, 10).join(", ")}${i.check.new_artists.length > 10 ? ` and ${i.check.new_artists.length - 10} more` : ""}.`}
            </p>
            {i.check.failed_count > 0 && (
              <>
                <p className="error">{i.check.failed_count} would be left out:</p>
                <ul>
                  {i.check.failed.map((f) => (
                    <li key={f.row}>
                      Row {f.row}: {f.error}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {download}
            {i.check.ready > 0 && (
              <ActionForm action={runImport.bind(null, i.id, i.check.ready)}>
                <button type="submit">Import {what(i.check.ready)}</button>
              </ActionForm>
            )}
          </section>
          <section className="card stack" aria-labelledby="columns">
            <h2 id="columns">Match the columns</h2>
            <ActionForm action={saveMapping.bind(null, i.id)}>
              <div className="grid-3">
                {i.fields.map((f) => (
                  <div className="field" key={f.key}>
                    <label htmlFor={`map-${f.key}`}>
                      {f.label}
                      {f.required && " (needed)"}
                    </label>
                    <select id={`map-${f.key}`} name={`map-${f.key}`} defaultValue={i.mapping[f.key] ?? ""}>
                      <option value="">Not in this file</option>
                      {i.columns.map((c, n) => {
                        const example = i.sample.map((r) => r[n]).find(Boolean);
                        return (
                          <option key={n} value={n}>
                            {c || `Column ${n + 1}`}
                            {example && ` (${example.slice(0, 30)})`}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                ))}
                {i.kind === "works" && (
                  <>
                    <div className="field">
                      <label htmlFor="unit">Sizes without a unit are in</label>
                      <select id="unit" name="unit" defaultValue={i.options.unit}>
                        <option value="cm">Centimetres</option>
                        <option value="mm">Millimetres</option>
                        <option value="in">Inches</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="status">Works without an availability are</label>
                      <select id="status" name="status" defaultValue={i.options.status}>
                        <option value="available">Available</option>
                        <option value="draft">Drafts</option>
                      </select>
                    </div>
                  </>
                )}
              </div>
              <button type="submit" className="button-quiet">
                Check again
              </button>
            </ActionForm>
          </section>
        </>
      ) : (
        <>
          <section className="card stack" aria-labelledby="result">
            <h2 id="result">{i.status === "done" ? `${what(i.created_count)} added` : "Undone"}</h2>
            {i.status === "undone" && <p>{i.kept_count ? `${what(i.kept_count)} stayed, because somebody has used or changed them since.` : "Everything it added is gone again."}</p>}
            {i.status === "done" && (
              <p>
                <Link href={i.kind === "works" ? "/app/inventory" : "/app/contacts"}>See them in the list</Link>
              </p>
            )}
            {download}
            {i.status === "done" && (
              <ActionForm action={undoImport.bind(null, i.id)}>
                <p>Undo removes what this file added, except records used or changed since.</p>
                <button type="submit" className="button-quiet">
                  Undo this import
                </button>
              </ActionForm>
            )}
          </section>
          {i.images.length > 0 && gallery.permissions.includes("inventory.media.write") && (
            <section className="card stack" aria-labelledby="images">
              <h2 id="images">Add the images</h2>
              <p>
                {i.images.length} {i.images.length === 1 ? "work names" : "works name"} an image file, such as {i.images[0]!.file}. Choose the files and each goes to its work.
              </p>
              <MatchImages wanted={i.images} />
            </section>
          )}
        </>
      )}
    </>
  );
}
