import Link from "next/link";
import { ActionForm } from "../../action-form";
import { when } from "../inbox/enquiry";
import { extendHold, leaveWaitlist, releaseHold } from "./actions";

/** null when the contact belongs to another advisor: sales sees that a work is held, not for whom. */
type Person = { id: string; name: string } | null;

export interface Hold {
  id: string;
  copy: string;
  edition_size: number;
  until: string;
  note: string | null;
  released_at: string | null;
  release_reason: "released" | "expired" | "sold" | null;
  owner: string;
  contact: Person;
  artwork: { id: string; title: string; inventory_no: string };
}

/** Within a day, as on the dashboard. */
export const endingSoon = (h: Hold) => Date.parse(h.until) - Date.now() < 86_400_000;

export interface Waiting {
  id: string;
  created_at: string;
  contact: Person;
}

const REASONS = { released: "Released", expired: "Ran out", sold: "Sold" };
const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }); // YYYY-MM-DD, as date inputs want

/** The day `n` days from now in India. */
export const dayFromNow = (n: number) => DAY.format(Date.now() + n * 86_400_000);

const person = (p: Person) => (p ? <Link href={`/app/contacts/${p.id}`}>{p.name}</Link> : <span className="hint">Another advisor&apos;s collector</span>);

export function HoldTable({ holds, onWork = false, past = false }: { holds: Hold[]; onWork?: boolean; past?: boolean }) {
  return (
    <table>
      <thead>
        <tr>
          {!onWork && <th scope="col">Work</th>}
          <th scope="col">Held for</th>
          <th scope="col">{past ? "Ended" : "Until"}</th>
          <th scope="col">By</th>
          {!past && <th scope="col">Change</th>}
        </tr>
      </thead>
      <tbody>
        {holds.map((h) => (
          <tr key={h.id}>
            {!onWork && (
              <td>
                <Link href={`/app/inventory/${h.artwork.id}`}>{h.artwork.title}</Link> <span className="hint">{h.artwork.inventory_no}</span>
              </td>
            )}
            <td>
              {person(h.contact)}
              {h.edition_size > 1 && (
                <span className="hint">
                  {" "}
                  · copy {h.copy}
                </span>
              )}
              {h.note && <p className="hint">{h.note}</p>}
            </td>
            <td>{h.release_reason ? `${REASONS[h.release_reason]}, ${when(h.released_at!)}` : when(h.until)}</td>
            <td>{h.owner}</td>
            {!past && (
              <td className="row-actions">
                <ActionForm action={extendHold.bind(null, h.id)} className="inline">
                  <label htmlFor={`until-${h.id}`} className="visually-hidden">
                    New last day of the hold on {h.artwork.title}
                  </label>
                  <input id={`until-${h.id}`} name="until" type="date" min={dayFromNow(0)} max={dayFromNow(90)} required />
                  <button type="submit" className="button-quiet">
                    Extend
                  </button>
                </ActionForm>
                <ActionForm action={releaseHold.bind(null, h.id)}>
                  <button type="submit" className="button-quiet">
                    Release<span className="visually-hidden"> the hold on {h.artwork.title}</span>
                  </button>
                </ActionForm>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Waitlist({ waiting }: { waiting: Waiting[] }) {
  if (!waiting.length) return null;
  return (
    <>
      <h3>Waitlist</h3>
      <ol>
        {waiting.map((w) => (
          <li key={w.id}>
            <div className="row-actions">
              <span>
                {person(w.contact)} <span className="hint">since {when(w.created_at)}</span>
              </span>
              <ActionForm action={leaveWaitlist.bind(null, w.id)}>
                <button type="submit" className="button-quiet">
                  Remove<span className="visually-hidden"> {w.contact?.name ?? "this person"} from the waitlist</span>
                </button>
              </ActionForm>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
