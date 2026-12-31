import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { moveSeveral } from "../actions";
import { chosen, Chosen, type ChosenQuery } from "../chosen";
import { MOVES, REASONS } from "../moves";

export const metadata: Metadata = { title: "Move works · Gallery OS" };

/** S-INV-01 bulk move, inside the gallery's own places; what leaves them needs a challan. */
export default async function MovePage({ searchParams }: { searchParams: Promise<ChosenQuery> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.location.write")) redirect("/app");
  const works = await chosen(await searchParams, gallery.id);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return (
    <>
      <p className="hint">
        <Link href="/app/inventory">Inventory</Link>
      </p>
      <h1>
        Move {works.length} {works.length === 1 ? "work" : "works"}
      </h1>
      <section className="card">
        <Chosen works={works} />
      </section>
      {works.length > 0 && (
        <section className="card" aria-labelledby="to-heading">
          <h2 id="to-heading">Where to</h2>
          <ActionForm action={moveSeveral.bind(null, works.map((w) => w.id))}>
            <div className="grid-3">
              <div className="field">
                <label htmlFor="to">Place</label>
                <select id="to" name="to_location_id">
                  {gallery.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="reason">Why</label>
                <select id="reason" name="reason" defaultValue="storage">
                  {MOVES.map((r) => (
                    <option key={r} value={r}>
                      {REASONS[r]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="day">Day</label>
                <input id="day" name="day" type="date" defaultValue={today} max={today} required />
              </div>
            </div>
            <div className="field">
              <label htmlFor="note">Note, like the room, rack or shelf</label>
              <input id="note" name="note" maxLength={500} />
            </div>
            <p className="hint">Of a work in an edition, every copy that is in one of your places moves.</p>
            <button type="submit">Record the move</button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
