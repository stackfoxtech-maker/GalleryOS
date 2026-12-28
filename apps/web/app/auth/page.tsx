import type { Metadata } from "next";
import { safeNext } from "../../lib/auth";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in · Gallery OS", robots: { index: false } };

/**
 * S-PUB-21 sign in and sign up, with a one-time code by email.
 * shortcut: email only. Phone codes need an SMS provider; passkeys, social sign-in, the age check and consent per
 * purpose come with collector accounts. Second factor for owners (bible §33.1) comes with the permissions work.
 */
export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  return (
    <main className="narrow">
      <p className="brand" style={{ fontFamily: "var(--font-editorial)", fontSize: "var(--text-24)" }}>
        Gallery OS
      </p>
      <h1>Sign in</h1>
      <p className="hint">New here? Enter your email and we will set up your account.</p>
      <div className="card">
        <SignInForm next={next} />
      </div>
    </main>
  );
}
