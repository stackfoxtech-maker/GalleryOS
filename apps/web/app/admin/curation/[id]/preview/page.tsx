import type { Metadata } from "next";
import Link from "next/link";
import { adminApi } from "../../../../../lib/admin";
import { address } from "../../../../(public)/browse";
import { Modules, type Home } from "../../../../(public)/home";

export const metadata: Metadata = { title: "Preview of the home page · Admin" };

/** S-ADM-06 "Preview by city", and at a time to come. */
export default async function PreviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ city?: string; at?: string }> }) {
  const id = encodeURIComponent((await params).id);
  const { city = "", at = "" } = await searchParams;
  const home = await adminApi<Home>(address(`/home/${id}/preview`, { ...(city && { city }), ...(at && { at }) }));
  return (
    <>
      <p className="hint">
        <Link href="/admin/curation">Home page</Link> · <Link href={`/admin/curation/${id}`}>Back to the draft</Link>
      </p>
      <form className="row-actions">
        <div>
          <label htmlFor="city">City</label>
          <select id="city" name="city" defaultValue={city}>
            <option value="">All of India</option>
            {home.cities.map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="at">Hero slides due at, India time</label>
          <input id="at" name="at" type="datetime-local" defaultValue={at} />
        </div>
        <button className="button-quiet">Show</button>
      </form>
      <div className="public">
        <h1 className="serif">Art from galleries across India</h1>
        <Modules modules={home.modules} />
      </div>
    </>
  );
}
