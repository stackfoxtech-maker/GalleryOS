"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Each tab is a page with its own address (S-PUB-05). */
export function Tabs({ base, tabs }: { base: string; tabs: [string, string][] }) {
  const here = usePathname();
  return (
    <nav aria-label="Gallery" className="tabs">
      {tabs.map(([path, label]) => (
        <Link key={path} href={base + path} aria-current={here === base + path ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
