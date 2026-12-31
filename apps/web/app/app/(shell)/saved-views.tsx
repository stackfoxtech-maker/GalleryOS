import Link from "next/link";
import { ActionForm } from "../action-form";
import { removeView, saveView } from "./inventory/actions";

export interface View {
  id: string;
  name: string;
  query: string;
}
type Page = "inventory" | "contacts";

/** A saved view is the list's address with a name; these are its links. */
export const viewLinks = (page: Page, views: View[], now: string) =>
  views.map((v) => (
    <li key={v.id}>
      <Link href={`/app/${page}?${v.query}`} aria-current={v.query === now ? "page" : undefined}>
        {v.name}
      </Link>
    </li>
  ));

export function SaveViews({ page, views, now, title, example, hint }: { page: Page; views: View[]; now: string; title: string; example: string; hint: string }) {
  return (
    <details className="card">
      <summary>{title}</summary>
      <ActionForm action={saveView.bind(null, page, now)}>
        <div className="field">
          <label htmlFor="view-name">Name for what you see now</label>
          <input id="view-name" name="name" maxLength={40} required placeholder={example} aria-describedby="view-hint" />
          <p id="view-hint" className="hint">
            {hint} Only you see it. The same name replaces the old one.
          </p>
        </div>
        <button type="submit">Save</button>
      </ActionForm>
      {views.map((v) => (
        <ActionForm key={v.id} action={removeView.bind(null, page, v.id)}>
          <p className="row-actions">
            {v.name}
            <button type="submit" className="button-quiet">
              Remove<span className="visually-hidden"> {v.name}</span>
            </button>
          </p>
        </ActionForm>
      ))}
    </details>
  );
}
