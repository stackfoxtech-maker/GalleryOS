import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { REASONS, TARGETS, type Target } from "../../../../../lib/moderation";
import { visitorToken } from "../../../../../lib/visitor";
import { ActionForm } from "../../../../app/action-form";
import { report } from "../../../moderation-actions";

export const metadata: Metadata = { title: "Report · Gallery OS", robots: { index: false } };

const PAGE: Partial<Record<Target, string>> = { post: "/p/", artwork: "/artwork/", show: "/show/", gallery: "/g/" };

/** S-PUB-15 "report", for everything visitors see. */
export default async function ReportPage({ params }: { params: Promise<{ type: string; target: string }> }) {
  const { type, target } = await params;
  if (!Object.hasOwn(TARGETS, type) || !/^[\w-]+$/.test(target)) notFound();
  const signedIn = await visitorToken();
  const back = PAGE[type as Target];
  return (
    <main id="main" className="narrow" tabIndex={-1}>
      <h1>Report this {type}</h1>
      {!signedIn && (
        <p className="row-actions">
          <Link href={`/auth?next=/report/${type}/${target}`} className="button">
            Sign in to report
          </Link>
          <Link href={back ? `/help/complaint?page=${encodeURIComponent(`${process.env.SITE_URL ?? ""}${back}${target}`)}` : "/help/complaint"} className="button button-quiet">
            Send a complaint without an account
          </Link>
        </p>
      )}
      <p>The gallery or person will not learn who reported it. We will write to you when we have looked at it.</p>
      {signedIn && (
      <ActionForm action={report.bind(null, type, target)}>
        <div className="field">
        <fieldset className="plain">
          <legend>What is wrong?</legend>
          {Object.entries(REASONS).map(([value, label]) => (
            <label key={value} className="check choice">
              <input type="radio" name="reason" value={value} required /> {label}
            </label>
          ))}
        </fieldset>
        </div>
        <div className="field">
          <label htmlFor="note">Tell us more (optional)</label>
          <textarea id="note" name="note" rows={4} maxLength={2000} aria-describedby="note-hint" />
          <p id="note-hint" className="hint">
            If it is about your own work or pictures, say how we can see that they are yours.
          </p>
        </div>
        <button type="submit">Send report</button>
      </ActionForm>
      )}
      {back && (
        <p>
          <Link href={`${back}${target}`}>Back to the {type}</Link>
        </p>
      )}
    </main>
  );
}
