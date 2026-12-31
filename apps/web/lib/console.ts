import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ACCESS_COOKIE, PLACE_COOKIE, TENANT_COOKIE } from "./auth";
import { unfinished, welcome } from "./sign-up";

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
        may_draft_posts: boolean;
        /** Also true for who may do more; without inventory.work.write only drafts (openTo in inventory/drafts.ts). */
        may_draft_works: boolean;
        /** The one this device works at comes first, so forms start with it. */
        locations: { id: string; name: string; kind: string }[];
        /** That one's id, when the person chose one. */
        place: string | null;
        /** §6.9: support that is let in and, for who decides, what waits. */
        support: { id: string; agent: string; scopes: string[]; ends_at: string | null; emergency: boolean; mine: boolean; waiting: boolean }[];
        /** True for the agent: here for support, not a member. */
        visiting: boolean;
        /** What Gallery OS switched off for now (ADM-008). */
        off: string[];
        /** PLT-009: whether they have one, and whether they must set one up before they can work here. */
        second_factor: { on: boolean; due: boolean };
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
export async function api<T>(path: string, init: Init = {}): Promise<T> {
  const res = await apiFetch(path, init);
  return (res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text()) as T;
}

/** As api, but null when opening the page would have to make a record and this person can only look (a suspended gallery, or support). */
export async function apiIfAllowed<T>(path: string, init: Init = {}): Promise<T | null> {
  return api<T>(path, init).catch((e: unknown) => {
    if (e instanceof ApiError && ["suspended", "support_read_only"].includes(e.problem?.code ?? "")) return null;
    throw e;
  });
}

interface Init {
  tenant?: string;
  method?: string;
  body?: unknown;
}

async function apiFetch(path: string, init: Init): Promise<Response> {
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
  if (!res.ok) {
    const problem = await res.json().catch(() => null);
    if (unfinished(problem?.code)) redirect(welcome(path.startsWith("/v1/admin") ? "/admin" : "/app"));
    if (problem?.code === "second_factor_required") redirect(`/app/second-factor${path.startsWith("/v1/admin") ? "?next=/admin" : ""}`);
    throw new ApiError(res.status, problem);
  }
  return res;
}

/** For a route that hands one of the API's files to the browser. `back` is where a fresh sign-in returns to. */
export async function apiFile(path: string, back: string, fileName?: string): Promise<Response> {
  const { gallery } = await getContext();
  let res: Response;
  try {
    res = await apiFetch(path, { tenant: gallery?.id });
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) throw e;
    if (e.problem?.code === "step_up_required") redirect(`/auth?confirm=1&next=${encodeURIComponent(back)}`);
    return new Response(e.message, { status: e.status });
  }
  return new Response(res.body, {
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/octet-stream",
      "content-disposition": fileName ? `attachment; filename="${fileName}"` : (res.headers.get("content-disposition") ?? "attachment"),
      "cache-control": "no-store",
    },
  });
}

/**
 * S-DSH-01: the signed-in user and the gallery they are working in, once per request. Falls back to their
 * first gallery when the remembered one is gone or was never chosen.
 */
export const getContext = cache(async (): Promise<Context> => {
  const jar = await cookies();
  let context = await api<Context>("/v1/me/context", { tenant: jar.get(TENANT_COOKIE)?.value });
  const first = context.galleries[0];
  if (!context.gallery && first) context = await api<Context>("/v1/me/context", { tenant: first.id });
  const { gallery } = context;
  if (gallery) {
    gallery.place = gallery.locations.find((l) => l.id === jar.get(PLACE_COOKIE)?.value)?.id ?? null; // another gallery's place is not found
    gallery.locations.sort((a, b) => Number(b.id === gallery.place) - Number(a.id === gallery.place));
  }
  return context;
});
