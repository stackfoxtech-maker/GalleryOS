import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { ACCESS_COOKIE, sessionEmail } from "../../../lib/auth";
import { signOut } from "../../app/actions";

export const metadata: Metadata = { robots: { index: false } };

/** The frame of a person's own pages (S-ACC). */
export default async function AccountLayout({ children }: { children: ReactNode }) {
  const email = sessionEmail((await cookies()).get(ACCESS_COOKIE)?.value);
  return (
    <main id="main" className="public" tabIndex={-1}>
      <div className="account-bar">
        <nav aria-label="Your account" className="row-actions">
          <Link href="/me/saves">Saved</Link>
          <Link href="/me/messages">Messages</Link>
          <Link href="/feed/following">Following</Link>
          <Link href="/me/privacy">Privacy and emails</Link>
          <Link href="/app">Gallery console</Link>
        </nav>
        {email && (
          <form action={signOut} className="row-actions">
            <span className="hint">{email}</span>
            <button className="button-quiet">Sign out</button>
          </form>
        )}
      </div>
      {children}
    </main>
  );
}
