import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, needsRefresh, safeNext } from "../../../lib/auth";
import { signUp, type SignUpState } from "../../../lib/sign-up";
import { ActionForm } from "../../app/action-form";
import { signOut } from "../../app/actions";
import { finish } from "./actions";

export const metadata: Metadata = { title: "Finish signing up · Gallery OS", robots: { index: false } };

/** S-PUB-21: age and consent, asked after the code so that only the email's owner learns whether it has an account. */
export default async function WelcomePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  const res = token && !needsRefresh(token) ? await signUp(token) : null;
  if (!res || res.status === 401) redirect(`/auth?next=${encodeURIComponent(next)}`);
  if (!res.ok) throw new Error(`sign-up: API returned ${res.status}`);
  const { adult, works } = (await res.json()) as SignUpState;
  if (adult) redirect(next);

  if (adult === false) {
    return (
      <main className="narrow">
        <h1>You must be 18 or older</h1>
        <p>Gallery OS accounts are for adults. We delete this account and its email address after one day{works && ", once your gallery has ended your access"}.</p>
        <p>
          You can look at everything on <Link href="/">Gallery OS</Link> without an account. If you want to ask a gallery about a work, a parent or guardian can write to it. Chose this by mistake? Sign up again when the account is gone.
        </p>
        <form action={signOut}>
          <button type="submit">Sign out</button>
        </form>
      </main>
    );
  }
  return (
    <main className="narrow">
      <h1>Finish signing up</h1>
      <div className="card">
        <ActionForm action={finish.bind(null, next)}>
          <div className="field">
            <fieldset className="plain">
              <legend>Your age</legend>
              <label className="check choice">
                <input type="radio" name="age" value="adult" required /> I am 18 or older
              </label>
              <label className="check choice">
                <input type="radio" name="age" value="minor" required /> I am under 18
              </label>
            </fieldset>
          </div>
          {next === "/app" && !works && (
            <div className="field">
              <fieldset className="plain">
                <legend>What brings you here</legend>
                <label className="check choice">
                  <input type="radio" name="as" value="collector" required /> I collect, or just look
                </label>
                <label className="check choice">
                  <input type="radio" name="as" value="gallery" required /> I run a gallery, or work at one
                </label>
                <label className="check choice">
                  <input type="radio" name="as" value="artist" required /> I am an artist
                </label>
              </fieldset>
              <span className="hint">This only decides which page opens next.</span>
            </div>
          )}
          <div className="field">
            <fieldset className="plain">
              <legend>Your choice</legend>
              <label className="check choice">
                <input type="checkbox" name="feed_history" value="yes" aria-describedby="feed-hint" /> Remember which posts I have seen
              </label>
            </fieldset>
            <span id="feed-hint" className="hint">
              Then new ones come first in your feed. We forget each after 14 days. You can change this under Privacy and emails.
            </span>
          </div>
          <p className="hint">
            We keep your email address to sign you in. A gallery gets your details only when you write to it and agree. The <Link href="/legal/privacy">privacy notice</Link> has the rest. By continuing you accept the <Link href="/legal/terms">terms</Link>.
          </p>
          <button type="submit">Continue</button>
        </ActionForm>
      </div>
      <form action={signOut} style={{ marginTop: "var(--s-4)" }}>
        <button type="submit" className="button-quiet">
          Not now, sign out
        </button>
      </form>
    </main>
  );
}
