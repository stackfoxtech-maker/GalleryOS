import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { createShow } from "../actions";

export const metadata: Metadata = { title: "New show · Gallery OS" };

export default async function NewShowPage() {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("exhibition.project.write")) redirect("/app/shows");
  return (
    <>
      <p className="hint">
        <Link href="/app/shows">Shows</Link>
      </p>
      <h1>New show</h1>
      <section className="card">
        <ActionForm action={createShow}>
          <div className="field">
            <label htmlFor="title">Title</label>
            <input id="title" name="title" maxLength={200} required />
          </div>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="starts_on">First day</label>
              <input id="starts_on" name="starts_on" type="date" required />
            </div>
            <div className="field">
              <label htmlFor="ends_on">Last day</label>
              <input id="ends_on" name="ends_on" type="date" required />
            </div>
          </div>
          <button type="submit">Create show</button>
        </ActionForm>
      </section>
    </>
  );
}
