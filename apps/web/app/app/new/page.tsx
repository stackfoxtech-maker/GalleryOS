import type { Metadata } from "next";
import Link from "next/link";
import { safeNext } from "../../../lib/auth";
import { getContext } from "../../../lib/console";
import { ActionForm } from "../action-form";
import { acceptInvitation, signOut } from "../actions";
import { CreateGalleryForm } from "./create-gallery-form";

export const metadata: Metadata = { title: "Create your gallery · Gallery OS" };

/** J1 step 1: someone signs up their gallery and becomes its owner, or joins one that invited them (S-SET-02). */
export default async function NewGalleryPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const { user, galleries, invitations } = await getContext();
  return (
    <main className="narrow">
      {invitations.length > 0 && (
        <section className="card stack" aria-labelledby="invited">
          <h1 id="invited">You are invited</h1>
          <ul className="checklist">
            {invitations.map((i) => (
              <li key={i.id}>
                <span>
                  <strong>{i.gallery}</strong> invited you as {i.role}.
                </span>
                <ActionForm action={acceptInvitation.bind(null, i.id)}>
                  <button type="submit">
                    Join<span className="visually-hidden"> {i.gallery}</span>
                  </button>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}
      {invitations.length > 0 ? (
        <h2>Or create your own gallery</h2>
      ) : (
        <h1>{galleries.length ? "Add another gallery" : "Create your gallery"}</h1>
      )}
      <p className="hint">
        Signed in as {user.email ?? user.phone}.
      </p>
      <div className="card">
        <CreateGalleryForm next={next} />
      </div>
      {next === "/app" && (
        <p className="hint">
          Already listed on Gallery OS? <Link href="/galleries">Find your gallery</Link> and claim its page.
        </p>
      )}
      <form action={signOut} style={{ marginTop: "var(--s-4)" }}>
        <button type="submit" className="button-quiet">
          Sign out
        </button>
      </form>
    </main>
  );
}
