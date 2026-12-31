import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ACCESS_COOKIE, TENANT_COOKIE } from "./auth";

export interface GallerySummary {
  id: string;
  name: string;
  slug: string;
  status: "trial" | "active" | "past_due" | "suspended" | "closed";
}

export interface Context {
  user: { id: string; display_name: string; email: string | null; phone: string | null };
  galleries: GallerySummary[];
  /** Open invitations to this person's email, from any gallery. */
  invitations: { id: string; gallery: string; role: string; expires_at: string }[];
  gallery:
    | (GallerySummary & {
        roles: { code: string; name: string }[];
        permissions: string[];
        /** What they have to ask someone else to approve. */
        may_request: string[];
        locations: { id: string; name: string; kind: string }[];
      })
    | null;
}

/** An answer from the API that the page can show, e.g. a validation message. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: { code?: string; title?: string; detail?: string } | null,
  ) {
    super(problem?.detail ?? problem?.title ?? `API returned ${status}`);
  }
}

/** Calls the API as the signed-in user, inside `tenant` when given. Sends people to sign in when the session is gone. */
export async function api<T>(path: string, init: { tenant?: string; method?: string; body?: unknown } = {}): Promise<T> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) redirect("/auth");
  const res = await fetch(`${process.env.API_URL}${path}`, {
    method: init.method ?? "GET",
    cache: "no-store",
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.tenant && { "x-tenant-id": init.tenant }),
      ...(init.body !== undefined && { "content-type": "application/json" }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (res.status === 401) redirect("/auth");
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  return (res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text()) as T;
}

/**
 * S-DSH-01: the signed-in user and the gallery they are working in, once per request. Falls back to their
 * first gallery when the remembered one is gone or was never chosen.
 */
export const getContext = cache(async (): Promise<Context> => {
  const remembered = (await cookies()).get(TENANT_COOKIE)?.value;
  const context = await api<Context>("/v1/me/context", { tenant: remembered });
  const first = context.galleries[0];
  if (context.gallery || !first) return context;
  return api<Context>("/v1/me/context", { tenant: first.id });
});
