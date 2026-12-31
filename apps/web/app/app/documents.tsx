import { DOCUMENTS } from "../../lib/verification";
import { ActionForm, type FormState } from "./action-form";

type Act = (state: FormState, form: FormData) => Promise<FormState>;

/** Documents a gallery sends to be checked. Without `add` they can only be seen. */
export function Documents({ documents, kinds, add, remove }: { documents: { id: string; kind: string; file_name: string }[]; kinds: string[]; add?: Act; remove: (id: string) => Act }) {
  return (
    <>
      <p className="hint">Stored encrypted. Only the people who check galleries can open them, and they are deleted after the check has been on record long enough.</p>
      {documents.length > 0 && (
        <ul className="plain-list">
          {documents.map((d) => (
            <li key={d.id} className="row-actions">
              <span className="grow wrap">
                <strong>{DOCUMENTS[d.kind]}</strong> <span className="hint">{d.file_name}</span>
              </span>
              {add && (
                <ActionForm action={remove(d.id)}>
                  <button type="submit" className="button-quiet" aria-label={`Remove ${d.file_name}`}>
                    Remove
                  </button>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      )}
      {add && (
        <ActionForm action={add}>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="kind">Document</label>
              <select id="kind" name="kind">
                {kinds.map((k) => (
                  <option key={k} value={k}>
                    {DOCUMENTS[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="file">File (PDF, JPEG or PNG, up to 3 MB)</label>
              <input id="file" name="file" type="file" accept="application/pdf,image/jpeg,image/png" required />
            </div>
          </div>
          <button type="submit" className="button-quiet">
            Add
          </button>
        </ActionForm>
      )}
    </>
  );
}
