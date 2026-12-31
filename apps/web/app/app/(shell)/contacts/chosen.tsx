import Link from "next/link";
import { notFound } from "next/navigation";
import { ApiError, api } from "../../../../lib/console";
import type { Listed } from "./contact-fields";

export type ChosenQuery = { id?: string | string[] };

/** The contacts ticked in the list, which come in the address. */
export async function chosen(query: ChosenQuery, tenant: string): Promise<Listed[]> {
  const ids = [query.id ?? []].flat();
  if (!ids.length) return [];
  try {
    return (await api<{ contacts: Listed[] }>(`/v1/contacts?${new URLSearchParams({ ids: ids.join(",") })}`, { tenant })).contacts;
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) notFound();
    throw e;
  }
}

export const NoneChosen = () => (
  <p>
    Tick contacts in <Link href="/app/contacts">the list</Link> first.
  </p>
);
