"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
}

/** The navigation rail. The layout has already left out what the user may not open. At one location, the inventory opens with what is there. */
export function Nav({ items, place }: { items: NavItem[]; place?: string | null }) {
  const path = usePathname();
  // The deepest item containing this page is current, so /app/inventory/123 marks Inventory.
  const current = items
    .filter((item) => path === item.href || path.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label="Console" className="rail">
      <ul>
        {items.map((item) => (
          <li key={item.href}>
            <Link href={place && item.href === "/app/inventory" ? `${item.href}?place=${place}` : item.href} aria-current={item.href === current ? (path === item.href ? "page" : "true") : undefined}>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
