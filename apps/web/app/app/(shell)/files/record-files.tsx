import { api } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { when } from "../inbox/enquiry";
import { addFile, removeFile } from "./actions";

interface RecordFile {
  id: string;
  name: string;
  label: string | null;
  size: number;
  created_at: string;
  by: string;
}

/** The papers kept with a work, an artist or a contact, for people who may edit it. */
export async function RecordFiles({ tenant, record, id, edit }: { tenant: string; record: "artwork" | "artist" | "contact"; id: string; edit: boolean }) {
  const { files, files_on } = await api<{ files: RecordFile[]; files_on: boolean }>(`/v1/files?record=${record}&record_id=${id}`, { tenant });
  return (
    <section className="card stack" aria-labelledby="record-files">
      <h2 id="record-files">Files</h2>
      <p className="hint">Bills, valuations, signed papers. Only people in your gallery who can edit this {record} see them.</p>
      {files.length > 0 && (
        <ul className="plain-list">
          {files.map((f) => (
            <li key={f.id}>
              <a href={`/app/files/${f.id}`} download>
                {f.label ?? f.name}
              </a>{" "}
              <span className="hint">
                {f.label && `${f.name} · `}
                {Math.max(1, Math.round(f.size / 1024)).toLocaleString("en-IN")} KB · {when(f.created_at)}, {f.by}
              </span>
              {edit && (
                <details>
                  <summary>
                    Remove<span className="visually-hidden"> {f.label ?? f.name}</span>
                  </summary>
                  <ActionForm action={removeFile.bind(null, f.id)}>
                    <p>The file is deleted for good.</p>
                    <button type="submit" className="button-quiet">
                      Delete the file
                    </button>
                  </ActionForm>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {edit && files_on && (
        <ActionForm action={addFile.bind(null, record, id)}>
          <div className="field">
            <label htmlFor="record-file">File (PDF, JPEG or PNG, up to 3 MB)</label>
            <input id="record-file" name="file" type="file" accept="application/pdf,image/jpeg,image/png" aria-describedby="record-file-hint" required />
            <span id="record-file-hint" className="hint">
              We check it for malware first.
            </span>
          </div>
          <div className="field">
            <label htmlFor="record-file-label">What it is (optional)</label>
            <input id="record-file-label" name="label" maxLength={120} placeholder="Valuation, March 2026" />
          </div>
          <button type="submit">Add the file</button>
        </ActionForm>
      )}
      {!files.length && !(edit && files_on) && <p className="hint">No files.</p>}
    </section>
  );
}
