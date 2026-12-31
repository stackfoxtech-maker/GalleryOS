import Link from "next/link";

const TABS = [
  ["/app/holds", "Holds", "sales.hold.write"],
  ["/app/holds?past=1", "Past holds", "sales.hold.write"],
  ["/app/offers", "Offers", "sales.offer.write"],
  ["/app/offers?closed=1", "Past offers", "sales.offer.write"],
] as const;

/** S-SAL-01's tabs, for what the person may see. */
export function Tabs({ here, permissions }: { here: (typeof TABS)[number][0]; permissions: string[] }) {
  return (
    <nav aria-label="Holds and offers" className="filters">
      {TABS.filter(([, , key]) => permissions.includes(key)).map(([href, label]) => (
        <Link key={href} href={href} aria-current={href === here ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
