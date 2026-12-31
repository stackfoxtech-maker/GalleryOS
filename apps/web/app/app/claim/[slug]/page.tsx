import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { Documents } from "../../documents";
import { addDocument, removeDocument, sendClaim, withdrawClaim } from "./actions";

export const metadata: Metadata = { title: "Claim a gallery · Gallery OS" };

interface Claim {
  listing: { name: string; city: string | null; website: string | null; address: string | null; state: "free" | "contest" | "taken"; disputed: boolean };
  claim: { status: string; answer: string | null } | null;
  documents: { id: string; kind: string; file_name: string }[];
  email: string | null;
  domain_proof: boolean;
  blocked: "yours" | "own_page" | null;
}

const STATUS: Record<string, string> = {
  waiting: "Sent. We will email you when it is decided.",
  more_info: "We need more proof. Add it and send the claim again.",
  approved: "Approved.",
  rejected: "Your last claim was not approved. You can send a new one with more proof.",
  reversed: "The transfer of this listing was reversed.",
};

/** S-PUB-20: proof, documents and the state of the claim, sent by the gallery that is open now. */
export default async function ClaimPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { gallery, user } = await getContext();
  if (!gallery) redirect(`/app/new?next=/app/claim/${encodeURIComponent(slug)}`);
  if (!gallery.permissions.includes("settings.org.write")) redirect("/app");
  let c: Claim;
  try {
    c = await api<Claim>(`/v1/listings/${encodeURIComponent(slug)}/claim`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const status = c.claim?.status;
  const waiting = status === "waiting";
  const editing = !status || ["draft", "more_info", "rejected", "withdrawn", "reversed"].includes(status);
  const documents = status && ["draft", "waiting", "more_info"].includes(status) ? c.documents : [];
  const may = editing && !c.blocked && c.listing.state !== "taken";
  return (
    <main className="signing stack">
      <p className="hint">
        <Link href="/app">{gallery.name}</Link>
      </p>
      <h1>Claim {c.listing.name}</h1>
      <p className="lines">{[c.listing.address, c.listing.city, c.listing.website].filter(Boolean).join("\n")}</p>
      {status && STATUS[status] && <p className={status === "more_info" ? "banner banner-warn" : "banner"}>{STATUS[status]}</p>}
      {c.claim?.answer && <p className="lines">{c.claim.answer}</p>}
      {(waiting || status === "more_info") && c.listing.disputed && <p>Someone else says this gallery is theirs too. We will look at both sides before anyone can change the page.</p>}
      {c.blocked === "yours" && (
        <p>
          This listing belongs to {gallery.name}. <Link href="/app/profile">Open its public profile</Link>.
        </p>
      )}
      {editing && c.blocked === "own_page" && (
        <p>
          {gallery.name} already has a public page of its own. If this listing is the same gallery, <Link href={`/claim/${slug}#removal`}>ask us to remove it</Link>.
        </p>
      )}
      {editing && !c.blocked && c.listing.state === "taken" && <p>Another gallery runs this page. Write to us if it should be yours.</p>}
      {(may || documents.length > 0) && (
        <>
          {may && (
            <section className="card stack" aria-labelledby="control">
              <h2 id="control">1. Show that it is yours</h2>
              {c.domain_proof ? (
                <p className="open">Your email {c.email} is on the gallery's website address. That is enough, documents are optional.</p>
              ) : (
                <p>
                  {user.email ?? "Your account"} is not on the gallery's website address, so add at least one document with the gallery's name and address. Or sign in with an email on that address.
                </p>
              )}
            </section>
          )}
          <section className="card stack" aria-labelledby="documents">
            <h2 id="documents">{may ? "2. Documents" : "Documents"}</h2>
            <Documents documents={documents} kinds={["gstin", "udyam", "incorporation", "address"]} add={may ? addDocument.bind(null, slug) : undefined} remove={(id) => removeDocument.bind(null, slug, id)} />
          </section>
        </>
      )}
      {may && (
        <section className="card stack" aria-labelledby="send">
          <h2 id="send">3. Send</h2>
          <p>The listing will move to {gallery.name}. Its page goes offline until you have completed it and we have looked at it.</p>
          <ActionForm action={sendClaim.bind(null, slug)}>
            <div className="field">
              <label htmlFor="note">Anything we should know (optional)</label>
              <textarea id="note" name="note" rows={3} maxLength={2000} />
            </div>
            <button type="submit">Send the claim</button>
          </ActionForm>
        </section>
      )}
      {(waiting || status === "more_info") && (
        <ActionForm action={withdrawClaim.bind(null, slug)}>
          <button type="submit" className="button-quiet">
            Withdraw the claim
          </button>
        </ActionForm>
      )}
    </main>
  );
}
