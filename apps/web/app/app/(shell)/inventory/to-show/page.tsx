import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { addToShow } from "../actions";
import { chosen, Chosen, type ChosenQuery } from "../chosen";

export const metadata: Metadata = { title: "Add works to a show · Gallery OS" };

/** S-INV-01: the ticked works onto a show's checklist. */
export default async function ToShowPage({ searchParams }: { searchParams: Promise<ChosenQuery> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("exhibition.project.write")) redirect("/app");
  const [works, all] = await Promise.all([chosen(await searchParams, gallery.id), api<{ id: string; title: string; ends_on: string; state: string }[]>("/v1/exhibitions", { tenant: gallery.id })]);
  const shows = all.filter((s) => s.state === "upcoming" || s.state === "open");
  return (
    <>
      <p className="hint">
        <Link href="/app/inventory">Inventory</Link>
      </p>
      <h1>
        Add {works.length} {works.length === 1 ? "work" : "works"} to a show
      </h1>
      <section className="card">
        <Chosen works={works} />
      </section>
      {works.length > 0 && (
        <section className="card" aria-labelledby="which">
          <h2 id="which">Which show</h2>
          {shows.length === 0 ? (
            <p>
              No show is on or coming. <Link href="/app/shows">Start one</Link> first.
            </p>
          ) : (
            <ActionForm action={addToShow.bind(null, works.map((w) => w.id))}>
              <div className="field">
                <label htmlFor="show">Show</label>
                <select id="show" name="show">
                  {shows.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </div>
              <p className="hint">Of a work in an edition, copy 1 is added. Add other copies on the show&apos;s own page.</p>
              <button type="submit">Add them</button>
            </ActionForm>
          )}
        </section>
      )}
    </>
  );
}
