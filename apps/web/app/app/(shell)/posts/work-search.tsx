import { ActionForm, type FormState } from "../../action-form";

export interface FoundWork {
  id: string;
  title: string;
  artist: string;
  inventory_no: string;
}

/** Finds a work by a search that reloads the page, then does one thing with it. */
export function WorkSearch({ q, found, label, action }: { q: string; found: FoundWork[]; label: string; action: (id: string) => (state: FormState, form: FormData) => Promise<FormState> }) {
  return (
    <>
      <form className="filters" role="search">
        <label htmlFor="q" className="visually-hidden">
          Search your inventory
        </label>
        <input id="q" name="q" type="search" defaultValue={q} placeholder="Title, artist or number" maxLength={100} />
        <button type="submit" className="button-quiet">
          Search
        </button>
      </form>
      {q && !found.length && <p>No works match.</p>}
      {found.length > 0 && (
        <ul className="plain-list">
          {found.map((w) => (
            <li key={w.id}>
              <ActionForm action={action(w.id)} className="inline">
                <span>
                  {w.title} <span className="hint">{`${w.artist} · ${w.inventory_no}`}</span>
                </span>{" "}
                <button type="submit" className="button-quiet">
                  {label}
                  <span className="visually-hidden"> {w.title}</span>
                </button>
              </ActionForm>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
