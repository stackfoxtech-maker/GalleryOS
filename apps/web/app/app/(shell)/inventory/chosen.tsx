import Link from "next/link";
import { notFound } from "next/navigation";
import { ApiError, api } from "../../../../lib/console";
import type { Row } from "./columns";

export type ChosenQuery = { id?: string | string[] };

/** The works ticked in the list, which come in the address. */
export async function chosen(query: ChosenQuery, tenant: string): Promise<Row[]> {
  const ids = [query.id ?? []].flat();
  if (!ids.length) return [];
  try {
    return (await api<{ works: Row[] }>(`/v1/artworks?${new URLSearchParams({ ids: ids.join(",") })}`, { tenant })).works;
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) notFound();
    throw e;
  }
}

export function Chosen({ works }: { works: Row[] }) {
  if (!works.length) {
    return (
      <p>
        Tick works in <Link href="/app/inventory">the list</Link> first. Archived works cannot be chosen.
      </p>
    );
  }
  return (
    <ul className="plain-list">
      {works.map((w) => (
        <li key={w.id}>
          {w.title}{" "}
          <span className="hint">
            {w.artist}, {w.inventory_no}
            {w.places.length > 0 && `, now at ${w.places.map((p) => p.name).join(" and ")}`}
          </span>
        </li>
      ))}
    </ul>
  );
}
