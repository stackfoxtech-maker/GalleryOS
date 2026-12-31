import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { createArtist } from "../inventory/actions";
import { money } from "../invoices/invoice";
import { life, REPRESENTATION, type Profile } from "./artist";
import { ArtistFields } from "./artist-fields";

export const metadata: Metadata = { title: "Artists · Gallery OS" };

interface Row extends Pick<Profile, "name" | "birth_year" | "death_year" | "representation"> {
  id: string;
  works: number;
  consigned: number;
  sold: number;
  uncovered: number;
  agreements: number;
  due_minor: number | null;
}

/** S-ART-01 artists list. */
export default async function ArtistsPage({ searchParams }: { searchParams: Promise<{ q?: string; representation?: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  const { q = "", representation = "" } = await searchParams;
  const chosen = representation in REPRESENTATION ? representation : "";
  const filters = new URLSearchParams({ ...(q && { q }), ...(chosen && { representation: chosen }) });
  const edit = gallery.permissions.includes("inventory.work.write");
  const [artists, alike] = await Promise.all([
    api<Row[]>(`/v1/artists?${filters}`, { tenant: gallery.id }),
    edit ? api<{ id: string; name: string; other_id: string; other_name: string }[]>("/v1/artists/alike", { tenant: gallery.id }) : [],
  ]);
  const pays = ["finance.payout.prepare", "finance.payout.release"].some((key) => gallery.permissions.includes(key));
  const reads = gallery.permissions.includes("consignment.agreement.read");

  return (
    <>
      <h1>Artists</h1>
      <form className="filters" role="search">
        <label htmlFor="q" className="visually-hidden">
          Search artists
        </label>
        <input id="q" name="q" type="search" defaultValue={q} placeholder="Artist name" />
        <label htmlFor="show" className="visually-hidden">
          Represented or shown
        </label>
        <select id="show" name="representation" defaultValue={chosen}>
          <option value="">All artists</option>
          {Object.entries(REPRESENTATION).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button type="submit" className="button-quiet">
          Search
        </button>
      </form>
      {alike.length > 0 && (
        <details className="card">
          <summary>Perhaps entered twice ({alike.length})</summary>
          <ul className="plain-list">
            {alike.map((a) => (
              <li key={a.id + a.other_id}>
                <Link href={`/app/artists/${a.id}/merge?with=${a.other_id}`}>
                  {a.name} and {a.other_name}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
      {artists.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Artist</th>
              <th scope="col">Relationship</th>
              <th scope="col">Works</th>
              <th scope="col">On consignment</th>
              <th scope="col">Sold</th>
              {reads && <th scope="col">Agreements in force</th>}
              {pays && <th scope="col">To pay now</th>}
            </tr>
          </thead>
          <tbody>
            {artists.map((a) => (
              <tr key={a.id}>
                <td>
                  <Link href={`/app/artists/${a.id}`}>{a.name}</Link>
                  {life(a) && <span className="hint"> · {life(a)}</span>}
                  {a.uncovered > 0 && <span className="error"> {a.uncovered === 1 ? "1 work" : `${a.uncovered} works`} without a signed agreement</span>}
                </td>
                <td data-label="Relationship: ">{REPRESENTATION[a.representation]}</td>
                <td data-label="Works: ">{a.works}</td>
                <td data-label="On consignment: ">{a.consigned}</td>
                <td data-label="Sold: ">{a.sold}</td>
                {reads && <td data-label="Agreements in force: ">{a.agreements}</td>}
                {pays && <td data-label="To pay now: ">{!a.due_minor ? "—" : a.due_minor < 0 ? `Owes ${money(-a.due_minor)}` : money(a.due_minor)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">{q || chosen ? "No artists match." : "No artists yet."}</p>
      )}
      {edit && (
        <section className="card" aria-labelledby="add-artist">
          <h2 id="add-artist">Add an artist</h2>
          <ActionForm action={createArtist}>
            <ArtistFields share={gallery.permissions.includes("consignment.agreement.write")} />
            <button type="submit">Add artist</button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
