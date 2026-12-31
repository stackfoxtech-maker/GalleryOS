import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { ACCESS_COOKIE, sessionEmail } from "../../lib/auth";
import { siteUrl } from "../../lib/public";
import { CATEGORIES } from "./browse";
import { SearchBox } from "./search-box";

/** Each page is one address, whatever is filtered or came along in the query. */
export const generateMetadata = (): Metadata => ({ metadataBase: new URL(siteUrl()), alternates: { canonical: "./" } });

/** The frame of every page a visitor sees: H1 and H17 of §9.1. */
export default async function PublicLayout({ children }: { children: ReactNode }) {
  const signedIn = sessionEmail((await cookies()).get(ACCESS_COOKIE)?.value);
  return (
    <>
      <a href="#main" className="skip-link button">
        Skip to content
      </a>
      <header className="topbar">
        <Link href="/" className="brand">
          Gallery OS
        </Link>
        <nav aria-label="Main" className="row-actions">
          <Link href="/artworks">Artworks</Link>
          <Link href="/galleries">Galleries</Link>
          <Link href="/shows">Shows</Link>
          <Link href="/feed">Feed</Link>
        </nav>
        <span className="spacer" />
        <SearchBox />
        {signedIn ? <Link href="/me/saves">Account</Link> : <Link href="/auth?next=/me/saves">Sign in</Link>}
      </header>
      {children}
      <footer className="site-footer">
        <nav aria-label="Browse by medium">
          <ul>
            {Object.entries(CATEGORIES).map(([value, name]) => (
              <li key={value}>
                <Link href={`/artworks?category=${value}`}>{name}</Link>
              </li>
            ))}
            <li>
              <Link href="/galleries">All galleries</Link>
            </li>
            <li>
              <Link href="/shows">Shows and openings</Link>
            </li>
            <li>
              <Link href="/auth?next=/app/new">List your gallery</Link>
            </li>
          </ul>
        </nav>
        <nav aria-label="Help and policies">
          <ul>
            <li>
              <Link href="/help">Help</Link>
            </li>
            <li>
              <Link href="/help/complaint">Complaints and takedowns</Link>
            </li>
            <li>
              <Link href="/legal">Grievance officer, terms and policies</Link>
            </li>
            <li>
              <Link href="/legal/privacy">Privacy</Link>
            </li>
          </ul>
        </nav>
      </footer>
    </>
  );
}
