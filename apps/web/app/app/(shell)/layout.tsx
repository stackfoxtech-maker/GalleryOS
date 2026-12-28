import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getContext } from "../../../lib/console";
import { signOut, switchGallery } from "../actions";
import { Nav, type NavItem } from "./nav";
import { OfflineBanner } from "./offline-banner";

/**
 * The rail, in bible order. An item with a permission shows only to people who have it; the API still checks
 * every request. Each module adds its screens here as it ships.
 */
const NAV: (NavItem & { permission?: string })[] = [{ href: "/app", label: "Dashboard" }];

/**
 * S-DSH-01 workspace shell: one frame for every console screen.
 * shortcut: search, global create and alerts in the top bar, the location switcher and the support-session
 * banner come with the modules they open (search R2a, inventory, notifications, admin).
 */
export default async function ShellLayout({ children }: { children: ReactNode }) {
  const { user, galleries, gallery } = await getContext();
  if (!gallery) redirect("/app/new");
  const items = NAV.filter((item) => !item.permission || gallery.permissions.includes(item.permission));

  return (
    <div className="shell">
      <a href="#main" className="skip-link button">
        Skip to content
      </a>
      <header className="topbar">
        <Link href="/app" className="brand">
          Gallery OS
        </Link>
        {galleries.length > 1 ? (
          <form action={switchGallery}>
            <label htmlFor="gallery" className="visually-hidden">
              Gallery
            </label>
            <select id="gallery" name="gallery" defaultValue={gallery.id}>
              {galleries.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button type="submit" className="button-quiet">
              Open
            </button>
          </form>
        ) : (
          <span>{gallery.name}</span>
        )}
        <span className="spacer" />
        <Link href="/app/new" className="button button-quiet">
          Add gallery
        </Link>
        <form action={signOut}>
          <span className="hint">{user.display_name}</span>
          <button type="submit" className="button-quiet">
            Sign out
          </button>
        </form>
      </header>
      <Nav items={items} />
      <main id="main" className="page" tabIndex={-1}>
        <OfflineBanner />
        {gallery.status === "suspended" && (
          <p className="banner banner-danger" role="status">
            This gallery is suspended. You can look at records but not change them. Contact Gallery OS about billing.
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
