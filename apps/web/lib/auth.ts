/**
 * Supabase Auth, called from the server only. The browser holds the session in httpOnly cookies and never
 * sees a token (ADR 0002). Also used by proxy.ts, so nothing here may import next/headers.
 */
export const ACCESS_COOKIE = "gos_at";
export const REFRESH_COOKIE = "gos_rt";
export const TENANT_COOKIE = "gos_tenant";
/** Which of the gallery's locations this device works at. */
export const PLACE_COOKIE = "gos_place";
/** The session of someone who typed the emailed code but not yet the authenticator's. The API refuses it. */
export const HALF_COOKIE = "gos_half";

export interface Session {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

function call(path: string, body: unknown, more: Record<string, string> = {}, method = "POST") {
  return fetch(`${process.env.SUPABASE_URL}/auth/v1${path}`, {
    method,
    cache: "no-store",
    headers: {
      apikey: process.env.SUPABASE_PUBLISHABLE_KEY ?? "",
      "content-type": "application/json",
      ...more,
    },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
}

/** Sends a one-time code. Creates the account if needed, so the answer never says whether one exists. */
export const sendCode = (email: string) => call("/otp", { email, create_user: true });
/** `device` is the browser's user agent: Supabase keeps it with the session, for the list of signed-in devices. */
export const verifyCode = (email: string, token: string, device: string) => call("/verify", { type: "email", email, token }, { "user-agent": device });
export const refreshSession = (refreshToken: string) => call("/token?grant_type=refresh_token", { refresh_token: refreshToken });
/** Ends this session only; other devices stay signed in. */
export const signOutSession = (accessToken: string) => call("/logout?scope=local", {}, { authorization: `Bearer ${accessToken}` });

/** Sends a code to the old address and another to the new one. Nothing changes until both have come back. */
export const askEmailChange = (accessToken: string, email: string) => call("/user", { email }, { authorization: `Bearer ${accessToken}` }, "PUT");
/** `address` is the one that this code was sent to. The second right code answers with a new session. */
export const confirmEmailChange = (address: string, token: string, device: string) => call("/verify", { type: "email_change", email: address, token }, { "user-agent": device });

/** An authenticator app (PLT-009). shortcut: no passkeys yet; add them when Supabase's are past their trial. */
export interface Factor {
  id: string;
  friendly_name: string;
  status: "verified" | "unverified";
  created_at: string;
}
const as = (accessToken: string) => ({ authorization: `Bearer ${accessToken}` });
/** Null when the session is over. */
export async function factorsOf(accessToken: string): Promise<Factor[] | null> {
  const res = await call("/user", undefined, as(accessToken), "GET");
  if (res.status >= 500) throw new Error(`auth returned ${res.status}`);
  return res.ok ? (((await res.json()) as { factors?: Factor[] }).factors ?? []) : null;
}
export const newFactor = (accessToken: string, name: string) => call("/factors", { factor_type: "totp", friendly_name: name, issuer: "Gallery OS" }, as(accessToken));
export const removeFactor = (accessToken: string, id: string) => call(`/factors/${id}`, {}, as(accessToken), "DELETE");

/** Checks a code against these factors, so people need not say which of their devices it is from. The answer is the session, now with both steps done. */
export async function checkFactor(accessToken: string, ids: string[], code: string): Promise<Session | "wrong" | "wait"> {
  for (const id of ids) {
    const asked = await call(`/factors/${id}/challenge`, {}, as(accessToken));
    if (asked.status === 429) return "wait";
    if (!asked.ok) continue;
    const res = await call(`/factors/${id}/verify`, { challenge_id: ((await asked.json()) as { id: string }).id, code }, as(accessToken));
    if (res.ok) return (await res.json()) as Session;
    if (res.status === 429) return "wait";
  }
  return "wrong";
}

const base = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" } as const;

/** The cookies that hold a session: [name, value, options]. */
export function sessionCookies(s: Session) {
  return [
    [ACCESS_COOKIE, s.access_token, { ...base, maxAge: s.expires_in }],
    [REFRESH_COOKIE, s.refresh_token, { ...base, maxAge: 60 * 60 * 24 * 30 }],
  ] as const;
}

function claims(accessToken: string): { exp?: number; email?: string } {
  try {
    return JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString());
  } catch {
    return {};
  }
}

/** True when the access token is missing, unreadable or expires within a minute. Not a security check: the API verifies it. */
export function needsRefresh(accessToken: string | undefined): boolean {
  const exp = accessToken && claims(accessToken).exp;
  return !exp || exp * 1000 - 60_000 < Date.now();
}

/** The cookie between the two steps: [name, value, options]. Only the sign-in page gets it. */
export const halfCookie = (accessToken: string) => [HALF_COOKIE, accessToken, { ...base, path: "/auth", maxAge: 600 }] as const;

/** The email of a live session, to show who is signed in. Not a security check either. */
export function sessionEmail(accessToken: string | undefined): string | null {
  return accessToken && !needsRefresh(accessToken) ? (claims(accessToken).email ?? null) : null;
}

/** Where to go after signing in: only our own pages, so the link cannot send people elsewhere. */
export function safeNext(value: unknown): string {
  return typeof value === "string" && /^\/(app|admin|feed|p|g|artist|show|artwork|report|appeal|me)(\/[\w\-/]*)?$/.test(value) ? value : "/app";
}
