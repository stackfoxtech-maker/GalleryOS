import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ACCESS_COOKIE, factorsOf, safeNext, sessionEmail } from "../../lib/auth";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in · Gallery OS", robots: { index: false } };

/**
 * S-PUB-21 sign in and sign up, with a one-time code by email.
 * New people then finish on /auth/welcome.
 * shortcut: email only. Phone codes need an SMS provider, sign-in with Google or Apple an app registered there, and
 * passkeys wait until Supabase's are past their trial.
 */
export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; confirm?: string }> }) {
  const { next: to, confirm } = await searchParams;
  const next = safeNext(to);
  // §6.8 fresh sign-in: the same form, for someone already signed in.
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  const email = confirm ? sessionEmail(token) : null;
  const second = Boolean(email && (await factorsOf(token!))?.some((f) => f.status === "verified"));
  return (
    <main className="narrow">
      <p className="brand" style={{ fontFamily: "var(--font-editorial)", fontSize: "var(--text-24)" }}>
        Gallery OS
      </p>
      <h1>{email ? "Confirm it is you" : "Sign in"}</h1>
      {email && <p className="hint">This step needs a new code. Then you come back to the page you were on.</p>}
      <div className="card">
        <SignInForm next={next} email={email} second={second} />
      </div>
    </main>
  );
}
