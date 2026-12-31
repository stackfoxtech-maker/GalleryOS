/**
 * Supabase Auth, called from the server only. The browser holds the session in httpOnly cookies and never
 * sees a token (ADR 0002). Also used by proxy.ts, so nothing here may import next/headers.
 */
export const ACCESS_COOKIE = "gos_at";
export const REFRESH_COOKIE = "gos_rt";
export const TENANT_COOKIE = "gos_tenant";

export interface Session {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

function call(path: string, body: unknown, more: Record<string, string> = {}) {
  return fetch(`${process.env.SUPABASE_URL}/auth/v1${path}`, {
    method: "POST",
    cache: "no-store",
    headers: {
      apikey: process.env.SUPABASE_PUBLISHABLE_KEY ?? "",
      "content-type": "application/json",
      ...more,
    },
    body: JSON.stringify(body),
  });
}

/** Sends a one-time code. Creates the account if needed, so the answer never says whether one exists. */
export const sendCode = (email: string) => call("/otp", { email, create_user: true });
/** `device` is the browser's user agent: Supabase keeps it with the session, for the list of signed-in devices. */
export const verifyCode = (email: string, token: string, device: string) => call("/verify", { type: "email", email, token }, { "user-agent": device });
export const refreshSession = (refreshToken: string) => call("/token?grant_type=refresh_token", { refresh_token: refreshToken });
/** Ends this session only; other devices stay signed in. */
export const signOutSession = (accessToken: string) => call("/logout?scope=local", {}, { authorization: `Bearer ${accessToken}` });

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

/** The email of a live session, to show who is signed in. Not a security check either. */
export function sessionEmail(accessToken: string | undefined): string | null {
  return accessToken && !needsRefresh(accessToken) ? (claims(accessToken).email ?? null) : null;
}

/** Where to go after signing in: only our own pages, so the link cannot send people elsewhere. */
export function safeNext(value: unknown): string {
  return typeof value === "string" && /^\/(app|admin|feed|p|g|artist|show|artwork|report|appeal|me)(\/[\w\-/]*)?$/.test(value) ? value : "/app";
}
