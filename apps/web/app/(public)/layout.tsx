import Link from "next/link";
import type { ReactNode } from "react";

/** The frame of every page a visitor sees. */
export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <a href="#main" className="skip-link button">
        Skip to content
      </a>
      <header className="topbar">
        <Link href="/" className="brand">
          Gallery OS
        </Link>
        <span className="spacer" />
        <Link href="/auth">Sign in</Link>
      </header>
      {children}
    </>
  );
}
