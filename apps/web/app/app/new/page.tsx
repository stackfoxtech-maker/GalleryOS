import type { Metadata } from "next";
import { getContext } from "../../../lib/console";
import { signOut } from "../actions";
import { CreateGalleryForm } from "./create-gallery-form";

export const metadata: Metadata = { title: "Create your gallery · Gallery OS" };

/** J1 step 1: someone signs up their gallery and becomes its owner. */
export default async function NewGalleryPage() {
  const { user, galleries } = await getContext();
  return (
    <main className="narrow">
      <h1>{galleries.length ? "Add another gallery" : "Create your gallery"}</h1>
      <p className="hint">
        Signed in as {user.email ?? user.phone}.
      </p>
      <div className="card">
        <CreateGalleryForm />
      </div>
      <form action={signOut} style={{ marginTop: "var(--s-4)" }}>
        <button type="submit" className="button-quiet">
          Sign out
        </button>
      </form>
    </main>
  );
}
