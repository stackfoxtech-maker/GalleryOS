import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "../../../app/action-form";
import { loadGallery } from "../../g/[slug]/gallery";
import { askRemoval } from "./actions";

export const metadata: Metadata = { title: "Claim a gallery · Gallery OS", robots: { index: false } };

/** S-PUB-20, first step: is this your gallery? The claim itself is sent from the gallery's account. */
export default async function ClaimPage({ params }: { params: Promise<{ slug: string }> }) {
  const g = await loadGallery((await params).slug);
  if (!g) notFound();
  const host = g.website && new URL(g.website).hostname.replace(/^www\./, "");
  return (
    <main id="main" className="public" tabIndex={-1}>
      <h1>Is this your gallery?</h1>
      <section className="card stack" aria-labelledby="listing">
        <h2 id="listing" className="serif">
          {g.name}
        </h2>
        <p className="lines">{[g.places[0]?.address, g.city].filter(Boolean).join("\n")}</p>
        {g.website && <p>{host}</p>}
        <Link href={`/g/${g.slug}`}>See the page</Link>
      </section>
      <section aria-labelledby="claim" className="measure">
        <h2 id="claim">{g.claimed ? "It should be yours" : "Claim it"}</h2>
        {g.claimed && <p>Another account runs this page. If it should be yours, send a claim with proof. We look at both sides.</p>}
        <ol>
          <li>Sign in with your work email{host && `, best one that ends in @${host}`}.</li>
          <li>Create your gallery's account if you do not have one.</li>
          <li>Send the claim. If your email is not on the gallery's website, add a document such as the GST certificate.</li>
          <li>We check it and email you.</li>
        </ol>
        <Link href={`/app/claim/${g.slug}`} className="button">
          Claim this gallery
        </Link>
      </section>
      {!g.claimed && (
        <section aria-labelledby="removal" className="measure">
          <h2 id="removal">Or have it removed</h2>
          <p>This page was made from public information. If you do not want it here, ask us to remove it. You do not need an account.</p>
          <ActionForm action={askRemoval.bind(null, g.slug)}>
            <div className="field">
              <label htmlFor="email">Your email, if we may ask back (optional)</label>
              <input id="email" name="email" type="email" maxLength={254} autoComplete="email" />
            </div>
            <div className="field">
              <label htmlFor="reason">Reason (optional)</label>
              <textarea id="reason" name="reason" rows={2} maxLength={1000} />
            </div>
            <button type="submit" className="button-quiet">
              Ask to remove this page
            </button>
          </ActionForm>
        </section>
      )}
    </main>
  );
}
