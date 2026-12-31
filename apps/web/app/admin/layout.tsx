import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { staff, type StaffRole } from "../../lib/admin";
import { Nav, type NavItem } from "../app/(shell)/nav";
import { signOut } from "../app/actions";

export const metadata: Metadata = { title: "Admin · Gallery OS", robots: { index: false } };

/** The staff rail; the API checks every request again. Each admin screen adds itself here. */
const NAV: (NavItem & { roles: StaffRole[] })[] = [
  { href: "/admin/tenants", label: "Galleries", roles: ["PSA", "SUP", "PFIN"] },
  { href: "/admin/verification", label: "Verification", roles: ["VER", "PSA"] },
  { href: "/admin/claims", label: "Claims", roles: ["VER", "TNS", "PSA"] },
  { href: "/admin/moderation", label: "Moderation", roles: ["TNS", "PSA"] },
  { href: "/admin/grievances", label: "Grievances", roles: ["TNS", "PSA"] },
  { href: "/admin/support", label: "Support access", roles: ["SUP", "PSA"] },
  { href: "/admin/curation", label: "Home page", roles: ["PCUR", "PSA"] },
  { href: "/admin/system", label: "System", roles: ["PSA"] },
];

/** §23.12: the platform's own staff. Anyone else gets a 404 from the first call. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const me = await staff();
  const waiting: Record<string, number> = { "/admin/verification": me.waiting, "/admin/claims": me.claims, "/admin/moderation": me.moderation, "/admin/grievances": me.grievances };
  const items = NAV.filter((i) => i.roles.some((r) => me.roles.includes(r))).map((i) => (waiting[i.href] ? { ...i, label: `${i.label} (${waiting[i.href]})` } : i));
  return (
    <div className="shell">
      <a href="#main" className="skip-link button">
        Skip to content
      </a>
      <header className="topbar">
        <Link href="/admin" className="brand">
          Gallery OS admin
        </Link>
        <span className="spacer" />
        <form action={signOut}>
          <span className="hint">{me.name}</span>
          <button type="submit" className="button-quiet">
            Sign out
          </button>
        </form>
      </header>
      <Nav items={items} />
      <main id="main" className="page" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
