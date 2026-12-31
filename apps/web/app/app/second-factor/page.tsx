import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, factorsOf, safeNext } from "../../../lib/auth";
import { getContext } from "../../../lib/console";
import { ActionForm } from "../action-form";
import { signOut } from "../actions";
import { remove } from "./actions";
import { SetUpForm } from "./set-up-form";

export const metadata: Metadata = { title: "Second step at sign-in · Gallery OS" };

/** PLT-009: a code from an authenticator app at sign-in. Owners, directors, accountants, HR and platform staff need one; anyone may have one. */
export default async function SecondFactorPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const [{ gallery }, factors] = await Promise.all([getContext(), factorsOf((await cookies()).get(ACCESS_COOKIE)?.value ?? "")]);
  if (!factors) redirect("/auth?next=/app/second-factor");
  const devices = factors.filter((f) => f.status === "verified");
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
  return (
    <main className="narrow">
      <h1>{devices.length ? "Your authenticators" : "Add a second step to sign in"}</h1>
      {devices.length === 0 && (
        <p>
          {gallery?.second_factor.due && "Your role can see money and people's details, so it needs this. "}
          After the code we email you, you also type a code from an app on your phone. Then someone who gets into your email still cannot open your gallery.
        </p>
      )}
      {devices.map((f) => (
        <section key={f.id} className="card" aria-label={f.friendly_name}>
          <strong>{f.friendly_name}</strong> <span className="hint">added {day(f.created_at)}</span>
          <details>
            <summary>
              Remove<span className="visually-hidden"> {f.friendly_name}</span>
            </summary>
            <ActionForm action={remove.bind(null, f.id)}>
              <div className="field">
                <label htmlFor={f.id}>A code from any of your authenticators</label>
                <input id={f.id} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required />
              </div>
              <button type="submit" className="button-quiet">
                Remove it
              </button>
            </ActionForm>
          </details>
        </section>
      ))}
      {devices.length === 1 && <p className="banner banner-warn">Add a second device too, such as a tablet or a password manager. If you lose the only one, we have to check who you are before you can get in.</p>}
      <section className="card stack" aria-labelledby="add">
        <h2 id="add">{devices.length ? "Add another" : "Set it up"}</h2>
        <p className="hint">You need an authenticator app: Google Authenticator, Microsoft Authenticator, or a password manager that shows codes.{devices.length === 0 && " Your other devices are signed out when you switch it on."}</p>
        <SetUpForm next={devices.length ? "/app/second-factor" : next} />
      </section>
      <div className="row-actions" style={{ marginTop: "var(--s-4)" }}>
        {!gallery?.second_factor.due && <Link href={next}>Back</Link>}
        <form action={signOut}>
          <button type="submit" className="button-quiet">
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
