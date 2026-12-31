import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { day } from "../invoices/invoice";
import { STATES, type ShowRow } from "./show";

export const metadata: Metadata = { title: "Shows · Gallery OS" };

/** The gallery's shows, the latest first; each opens S-EXH-02. */
export default async function ShowsPage() {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  const shows = await api<ShowRow[]>("/v1/exhibitions", { tenant: gallery.id });
  const edit = gallery.permissions.includes("exhibition.project.write");
  return (
    <>
      <div className="page-head">
        <h1>Shows</h1>
        {edit && (
          <Link href="/app/shows/new" className="button">
            New show
          </Link>
        )}
      </div>
      {shows.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Show</th>
              <th scope="col">Dates</th>
              <th scope="col">Where</th>
              <th scope="col">Works</th>
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {shows.map((s) => (
              <tr key={s.id}>
                <td>
                  <Link href={`/app/shows/${s.id}`}>{s.title}</Link>
                </td>
                <td>
                  {day(s.starts_on)} to {day(s.ends_on)}
                </td>
                <td>{[s.venue_name, s.venue_city].filter(Boolean).join(", ")}</td>
                <td>{s.works}</td>
                <td>
                  {STATES[s.state]}
                  {s.state !== "cancelled" && (s.published ? " · Public" : " · Not public")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <section className="card">
          <h2>No shows yet</h2>
          <p>A show has its dates, a statement and a list of works. Publish it, and visitors find it under Shows and on your page.</p>
        </section>
      )}
    </>
  );
}
