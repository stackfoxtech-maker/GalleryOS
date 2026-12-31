import type { Metadata } from "next";
import Link from "next/link";
import { asPerson } from "../../../../../lib/visitor";
import { pageOf } from "../../../../../lib/public";
import { ActionForm } from "../../../../app/action-form";
import { Pages, priceLine, type Work } from "../../../work-card";
import { askAbout } from "../actions";

export const metadata: Metadata = { title: "Ask about saved works · Gallery OS" };

/** S-ACC-02 "ask about several works at once (one thread per gallery)". */
export default async function AskPage({ searchParams }: { searchParams: Promise<{ board?: string; page?: string }> }) {
  const { board, page: at } = await searchParams;
  const page = pageOf(at);
  const mine = await asPerson<{ boards: { id: string; name: string }[]; works: Work[]; more: boolean }>(`/me/saves?page=${page}${board ? `&board=${encodeURIComponent(board)}` : ""}`, "/me/messages/new");
  const works = mine?.works ?? [];
  return (
    <div className="measure">
      <p className="hint">
        <Link href="/me/messages">Messages</Link>
      </p>
      <h1>Ask about saved works</h1>
      <p>Each gallery gets one message, about its own works only.</p>
      {works.length === 0 ? (
        <p>
          You have no saved works. Choose Save under a work in <Link href="/artworks">Artworks</Link>.
        </p>
      ) : (
        <ActionForm action={askAbout}>
          <div className="field">
            <fieldset className="plain">
              <legend>Which works?</legend>
              {works.map((w) => (
                <label key={w.slug} className="check choice">
                  <input type="checkbox" name="artwork" value={w.slug} />
                  <span>
                    {w.title} by {w.artist.name}{" "}
                    <span className="hint">
                      {w.gallery.name} · {priceLine(w)}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
            <Pages page={page} more={mine!.more} href={board ? `/me/messages/new?board=${board}` : "/me/messages/new"} />
          </div>
          <div className="field">
            <label htmlFor="message">Message</label>
            <textarea id="message" name="message" rows={4} maxLength={2000} required />
          </div>
          <div className="field">
            <label htmlFor="name">Your name</label>
            <input id="name" name="name" autoComplete="name" maxLength={200} required />
          </div>
          <div className="field">
            <label htmlFor="phone">Phone (optional)</label>
            <input id="phone" name="phone" type="tel" autoComplete="tel" maxLength={30} />
          </div>
          <div className="choices field">
            <label>
              <input type="checkbox" name="consent" value="yes" required /> The galleries of these works will receive my name, email and phone number to answer this enquiry.
            </label>
          </div>
          <button type="submit">Send</button>
        </ActionForm>
      )}
    </div>
  );
}
