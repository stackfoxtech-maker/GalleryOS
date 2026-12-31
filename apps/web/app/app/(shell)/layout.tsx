import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { when } from "../../../lib/admin";
import { getContext } from "../../../lib/console";
import { seen } from "../../../lib/support";
import { leaveGallery } from "../../admin/support/actions";
import { signOut, switchGallery } from "../actions";
import { CreateMenu } from "./create-menu";
import { Nav, type NavItem } from "./nav";
import { OfflineBanner } from "./offline-banner";
import { REPORT_READERS } from "./reports/report";
import { SendDrafts } from "./send-drafts";

/**
 * The rail, in bible order. An item with a permission shows only to people who have it, or may ask for it (or any of several); the API still checks
 * every request. Each module adds its screens here as it ships.
 */
const NAV: (NavItem & { permission?: string | string[] })[] = [
  { href: "/app", label: "Dashboard" },
  { href: "/app/approvals", label: "Approvals", permission: ["approvals.decide", "credit_note", "refund", "discount", "offer", "price", "publish", "archive", "inventory_export", "contact_export"] },
  { href: "/app/inventory", label: "Inventory", permission: "inventory.work.read" },
  { href: "/app/artists", label: "Artists", permission: "inventory.work.read" },
  { href: "/app/consignments", label: "Consignments", permission: "consignment.agreement.read" },
  { href: "/app/consignments/challans", label: "Challans", permission: "consignment.challan.read" },
  { href: "/app/shows", label: "Shows", permission: "inventory.work.read" },
  { href: "/app/catalogue/quick", label: "Price lists", permission: "catalogue.publication.write" },
  { href: "/app/contacts", label: "Contacts", permission: "crm.contact.read" },
  { href: "/app/inbox", label: "Inbox", permission: "crm.contact.read" },
  { href: "/app/holds", label: "Holds", permission: "sales.hold.write" },
  { href: "/app/offers", label: "Offers", permission: "sales.offer.write" },
  { href: "/app/invoices", label: "Invoices", permission: ["sales.invoice.draft", "finance.report.read"] },
  { href: "/app/payments", label: "Payments", permission: ["finance.payment.record", "finance.report.read"] },
  { href: "/app/payouts", label: "Payouts", permission: ["finance.payout.prepare", "finance.payout.release"] },
  { href: "/app/profile", label: "Public profile", permission: "presence.profile.write" },
  { href: "/app/posts", label: "Posts", permission: "posts" },
  { href: "/app/reports", label: "Reports", permission: REPORT_READERS },
  { href: "/app/tax", label: "Tax and exports", permission: "finance.ledger.read" },
  { href: "/app/settings", label: "Settings", permission: "settings.org.write" },
  { href: "/app/settings/finance", label: "Tax and invoicing", permission: "finance.tax.configure" },
  { href: "/app/settings/access", label: "Users and access", permission: "settings.access.manage" },
  { href: "/app/settings/integrations", label: "Integrations", permission: "settings.integration.manage" },
  { href: "/app/settings/data", label: "Import and export", permission: ["inventory.import.run", "data.export.full", "inventory_export", "contact_export"] },
  { href: "/app/settings/security", label: "Security" },
];

const CREATE: (NavItem & { permission?: string })[] = [
  { href: "/app/inventory/new", label: "Work", permission: "inventory.work.write" },
  { href: "/app/contacts#add-contact", label: "Contact", permission: "crm.contact.write" },
  { href: "/app/invoices/new", label: "Invoice or quote", permission: "sales.invoice.draft" },
  { href: "/app/new", label: "Gallery" },
];

/**
 * S-DSH-01 workspace shell: one frame for every console screen.
 * shortcut: search and alerts in the top bar are release 2.
 */
export default async function ShellLayout({ children }: { children: ReactNode }) {
  const { user, galleries, invitations, gallery } = await getContext();
  if (!gallery) redirect("/app/new");
  if (gallery.second_factor.due) redirect("/app/second-factor");
  // Posts show to people who only draft them, too (S-MKT-07).
  const creates = CREATE.filter((c) => !c.permission || gallery.permissions.includes(c.permission) || (c.permission === "inventory.work.write" && gallery.may_draft_works));
  const items = NAV.filter((item) => !item.permission || (item.permission === "posts" && gallery.may_draft_posts) || [item.permission].flat().some((p) => gallery.permissions.includes(p) || gallery.may_request.includes(p)));

  return (
    <div className="shell">
      <a href="#main" className="skip-link button">
        Skip to content
      </a>
      <header className="topbar">
        <Link href="/app" className="brand">
          Gallery OS
        </Link>
        {galleries.length > 1 || gallery.locations.length > 1 ? (
          <form action={switchGallery} key={`${gallery.id} ${gallery.place}`}>
            {galleries.length > 1 ? (
              <>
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
              </>
            ) : (
              <span>{gallery.name}</span>
            )}
            {gallery.locations.length > 1 && (
              <>
                <label htmlFor="place" className="visually-hidden">
                  Location
                </label>
                <select id="place" name="place" defaultValue={gallery.place ?? ""}>
                  <option value="">All locations</option>
                  {[...gallery.locations]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                </select>
              </>
            )}
            <button type="submit" className="button-quiet">
              Open
            </button>
          </form>
        ) : (
          <span>{gallery.name}</span>
        )}
        <span className="spacer" />
        <Link href="/help">Help</Link>
        <CreateMenu items={creates} />
        <form action={signOut}>
          <span className="hint">{user.display_name}</span>
          <button type="submit" className="button-quiet">
            Sign out
          </button>
        </form>
      </header>
      <Nav items={items} place={gallery.place} />
      <main id="main" className="page" tabIndex={-1}>
        <OfflineBanner />
        {gallery.may_draft_works && <SendDrafts key={gallery.id} tenant={gallery.id} user={user.id} />}
        {invitations.length > 0 && (
          <p className="banner" role="status">
            {invitations.length === 1 ? `${invitations[0]!.gallery} invited you to join.` : `${invitations.length} galleries invited you to join.`}{" "}
            <Link href="/app/new">See invitations</Link>
          </p>
        )}
        {gallery.support.map((s) => (
          <div key={s.id} className={`banner ${s.waiting ? "banner-warn" : "banner-danger"}`} role="status">
            {s.waiting ? (
              <>
                {s.agent} from Gallery OS support asks to look at your records. <Link href="/app/settings/security/support">Decide</Link>
              </>
            ) : s.mine ? (
              <form action={leaveGallery.bind(null, s.id)}>
                You are here for support until {when(s.ends_at!)}: {seen(s.scopes)}. You can look but not change anything, and every request is kept.{" "}
                <button type="submit" className="button-quiet">
                  Leave
                </button>
              </form>
            ) : (
              <>
                {s.agent} from Gallery OS support can look at this gallery until {when(s.ends_at!)}: {seen(s.scopes)}.{s.emergency && " Opened for a security incident."}{" "}
                {gallery.permissions.includes("settings.access.manage") && !gallery.visiting && <Link href="/app/settings/security/support">See or end it</Link>}
              </>
            )}
          </div>
        ))}
        {gallery.off.length > 0 && (
          <p className="banner banner-warn" role="status">
            Gallery OS switched this off for now: {gallery.off.join(", ")}. Everything else works as before.
          </p>
        )}
        {gallery.status === "suspended" && (
          <p className="banner banner-danger" role="status">
            This gallery is suspended. You can look at records but not change them. Gallery OS emailed the reason to its owners.
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
