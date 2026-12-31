import Link from "next/link";

const TABS = { "/admin/system": "Switches", "/admin/system/reference": "Reference data", "/admin/system/audit": "Audit log", "/admin/system/staff": "Staff" };

/** The four pages of S-ADM-10. */
export function Tabs({ at }: { at: keyof typeof TABS }) {
  return (
    <nav aria-label="System" className="row-actions system-tabs">
      {Object.entries(TABS).map(([href, label]) =>
        href === at ? (
          <strong key={href} aria-current="page">
            {label}
          </strong>
        ) : (
          <Link key={href} href={href}>
            {label}
          </Link>
        ),
      )}
    </nav>
  );
}
