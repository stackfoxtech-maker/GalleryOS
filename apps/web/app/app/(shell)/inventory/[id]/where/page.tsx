import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { ActionForm } from "../../../../action-form";
import { day } from "../../../invoices/invoice";
import { recordDelivery, recordMove } from "../../actions";

export const metadata: Metadata = { title: "Where it is · Gallery OS" };

interface Copy {
  kind: "numbered" | "ap" | "hc";
  no: number;
  label: string;
  place: string | null;
  here: boolean | null;
  since: string | null;
  challan_id: string | null;
  sold: boolean;
  retired: boolean;
  buyer: string | null;
}
interface Where {
  id: string;
  title: string;
  inventory_no: string;
  edition_size: number;
  copies: Copy[];
  moves: { id: string; label: string; from: string | null; to: string; reason: string; completed_at: string; by: string | null; note: string | null; challan_id: string | null; challan: string | null }[];
}

const REASONS: Record<string, string> = {
  intake: "Arrived", display: "To show", storage: "To store", framing: "Framing", conservation: "Conservation", photography: "Photography",
  fair: "Fair", loan_out: "Loan", delivery: "Delivered", return: "Returned", correction: "Correction",
};
const MOVES = ["display", "storage", "photography", "framing", "conservation", "correction"];
const code = (c: Copy) => (c.kind === "numbered" ? String(c.no) : `${c.kind}-${c.no}`);

/** INV-004: where each copy is. The place follows from the moves; a wrong one is put right by another move. */
export default async function WherePage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  let w: Where;
  try {
    w = await api(`/v1/artworks/${encodeURIComponent((await params).id)}/movements`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const single = w.copies.length === 1;
  const challans = gallery.permissions.includes("consignment.challan.read");
  const movable = w.copies.filter((c) => !c.retired && c.here !== false);
  const sold = movable.filter((c) => c.sold);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format();
  const pick = (id: string, copies: Copy[]) =>
    single ? null : (
      <div className="field">
        <label htmlFor={id}>Copy</label>
        <select id={id} name="copy">
          {copies.map((c) => (
            <option key={code(c)} value={code(c)}>
              {c.label}, {c.place ?? "not recorded"}
            </option>
          ))}
        </select>
      </div>
    );
  const when = (id: string) => (
    <div className="field">
      <label htmlFor={id}>Day</label>
      <input id={id} name="day" type="date" defaultValue={today} max={today} required />
    </div>
  );

  return (
    <>
      <p className="hint">
        <Link href={`/app/inventory/${w.id}`}>{w.title}</Link> · {w.inventory_no}
      </p>
      <h1>Where it is</h1>
      <ul>
        {w.copies
          .filter((c) => single || c.place)
          .map((c) => (
            <li key={code(c)}>
              {!single && `${c.label}: `}
              {c.place ? (
                <>
                  <strong>{c.place}</strong> <span className="hint">since {day(c.since!)}</span>
                </>
              ) : (
                "Not recorded yet"
              )}
              {c.challan_id && c.here === false && challans && (
                <>
                  {" "}
                  <Link href={`/app/consignments/challans/${c.challan_id}`}>See the challan</Link>
                </>
              )}
            </li>
          ))}
      </ul>
      {!single && w.copies.every((c) => !c.place) && <p>No copy has a place yet.</p>}
      {gallery.permissions.includes("inventory.location.write") && movable.length > 0 && (
        <section className="card" aria-labelledby="move">
          <h2 id="move">Move it</h2>
          <ActionForm action={recordMove.bind(null, w.id)}>
            <div className="grid-3">
              {pick("copy", movable)}
              <div className="field">
                <label htmlFor="to">To</label>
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
                <select id="reason" name="reason">
                  {MOVES.map((r) => (
                    <option key={r} value={r}>
                      {REASONS[r]}
                    </option>
                  ))}
                </select>
              </div>
              {when("day")}
            </div>
            <div className="field">
              <label htmlFor="note">Note, like the room, rack or shelf</label>
              <input id="note" name="note" maxLength={500} />
            </div>
            <button type="submit">Record the move</button>
          </ActionForm>
          {gallery.permissions.includes("consignment.challan.write") && (
            <p>
              Leaves the gallery without being sold? <Link href={`/app/consignments/challans/new?${new URLSearchParams({ works: w.inventory_no })}`}>Make a delivery challan</Link>
            </p>
          )}
        </section>
      )}
      {gallery.permissions.includes("inventory.location.write") && sold.length > 0 && (
        <section className="card" aria-labelledby="deliver">
          <h2 id="deliver">Handed to the buyer</h2>
          <ActionForm action={recordDelivery.bind(null, w.id)}>
            <div className="grid-3">
              {pick("sold-copy", sold)}
              <div className="field">
                <label htmlFor="name">To</label>
                <input id="name" name="name" defaultValue={single ? (sold[0]!.buyer ?? "") : ""} required maxLength={200} />
              </div>
              {when("sold-day")}
            </div>
            <div className="field">
              <label htmlFor="sold-note">Note, like who collected it or the carrier</label>
              <input id="sold-note" name="note" maxLength={500} />
            </div>
            <button type="submit">Record the delivery</button>
          </ActionForm>
        </section>
      )}
      {w.moves.length > 0 && (
        <section aria-labelledby="history">
          <h2 id="history">Moves</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Day</th>
                {!single && <th scope="col">Copy</th>}
                <th scope="col">Move</th>
                <th scope="col">By</th>
              </tr>
            </thead>
            <tbody>
              {w.moves.map((m) => (
                <tr key={m.id}>
                  <td>{day(m.completed_at)}</td>
                  {!single && <td>{m.label}</td>}
                  <td>
                    {m.reason === "delivery" && m.challan_id ? "Sent" : REASONS[m.reason]}: {m.from ? `${m.from} to ${m.to}` : m.to}
                    {m.challan_id && challans && (
                      <>
                        {" "}
                        · <Link href={`/app/consignments/challans/${m.challan_id}`}>{m.challan}</Link>
                      </>
                    )}
                    {m.note && <span className="hint"> · {m.note}</span>}
                  </td>
                  <td>{m.by}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
