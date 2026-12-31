import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, needsRefresh, safeNext } from "./auth";
import { unfinished, welcome } from "./sign-up";

/** The session of whoever reads a public page, if they are signed in. */
export async function visitorToken(): Promise<string | null> {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  return token && !needsRefresh(token) ? token : null;
}

const call = (path: string, token: string | null, method = "GET", body?: unknown) =>
  fetch(`${process.env.API_URL}/v1${path}`, {
    method,
    cache: "no-store",
    headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body !== undefined && { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

/** As publicApi, but the answer may know the person. Someone whose session has ended, or who has not finished signing up, reads as a visitor. */
export async function visitorApi<T>(path: string): Promise<T | null> {
  const token = await visitorToken();
  let res = await call(`/public${path}`, token);
  if (token && (res.status === 401 || res.status === 403)) res = await call(`/public${path}`, null);
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`${path}: API returned ${res.status}`);
  return res.json();
}

/** Something about the signed-in person, for a page that works without it: null for a visitor or an ended session. */
export async function aboutPerson<T>(path: string): Promise<T | null> {
  const token = await visitorToken();
  const res = token && (await call(path, token));
  return res && res.ok ? res.json() : null;
}

/** Acts for the signed-in person on a public page; anyone else signs in first and comes back to `from`. */
export async function asPerson<T>(path: string, from: string, method = "GET", body?: unknown): Promise<T | null> {
  const res = await signedIn(path, from, method, body);
  if (res.status === 404) return null; // it left the site meanwhile
  if (!res.ok) throw new Error(`${path}: API returned ${res.status}`);
  return res.json();
}

/** The same for a form: a refusal becomes a message next to it. */
export async function sendAsPerson<T>(path: string, from: string, body?: unknown, method = "POST"): Promise<{ data?: T; error?: string }> {
  const res = await signedIn(path, from, method, body);
  if (res.ok) return { data: await res.json() };
  if (res.status >= 500) throw new Error(`${path}: API returned ${res.status}`);
  const problem = (await res.json()) as { title: string; detail?: string };
  return { error: res.status === 400 ? (problem.detail ?? problem.title) : [problem.title, problem.detail].filter(Boolean).join(". ") };
}

async function signedIn(path: string, from: string, method: string, body: unknown): Promise<Response> {
  const signIn = `/auth?next=${encodeURIComponent(safeNext(from))}`;
  const token = await visitorToken();
  if (!token) redirect(signIn);
  const res = await call(path, token, method, body);
  if (res.status === 401) redirect(signIn);
  const code = res.status === 403 ? (await res.clone().json()).code : undefined;
  if (unfinished(code)) redirect(welcome(safeNext(from)));
  if (code === "step_up_required") redirect(`${signIn}&confirm=1`);
  return res;
}
