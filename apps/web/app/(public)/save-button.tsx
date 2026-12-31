import { cache } from "react";
import { aboutPerson } from "../../lib/visitor";
import { save } from "./follow-actions";

/** Asked once for a page, however many works it shows. */
const saved = cache(async () => new Set(await aboutPerson<string[]>("/me/saves/slugs")));

/** Keeps a work in "Saved works". Someone signed out signs in first and comes back to the work. */
export async function SaveButton({ slug, title }: { slug: string; title: string }) {
  const on = (await saved()).has(slug);
  return (
    <form action={save.bind(null, slug, `/artwork/${slug}`, !on)}>
      <button className="button-quiet" aria-pressed={on}>
        {on ? "Saved" : "Save"}
        <span className="visually-hidden"> {title}</span>
      </button>
    </form>
  );
}
