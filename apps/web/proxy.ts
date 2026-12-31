import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_COOKIE, REFRESH_COOKIE, needsRefresh, refreshSession, sessionCookies, type Session } from "./lib/auth";

/** S-PUB-03 "deleted returns 410", which a page cannot answer itself. Asked only when the page itself is opened, not when a link to it is prefetched. */
async function archived(req: NextRequest): Promise<boolean> {
  const slug = /^\/artwork\/([a-z0-9-]{1,60})$/.exec(req.nextUrl.pathname)?.[1];
  if (!slug || (req.headers.get("sec-fetch-dest") ?? "document") !== "document") return false;
  const res = await fetch(`${process.env.API_URL}/v1/public/artworks/${slug}`, { method: "HEAD", cache: "no-store" }).catch(() => null);
  return res?.status === 410;
}

/** Console routes need a session; public pages only use one. Renews the access token shortly before it expires. */
export async function proxy(req: NextRequest) {
  if (await archived(req)) return NextResponse.rewrite(req.nextUrl, { status: 410 }); // the page says it in words
  if (!needsRefresh(req.cookies.get(ACCESS_COOKIE)?.value)) return NextResponse.next();

  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
  const open = !/^\/app(\/|$)/.test(req.nextUrl.pathname);
  if (open && !refreshToken) return NextResponse.next();
  const res = refreshToken ? await refreshSession(refreshToken) : undefined;
  if (!res?.ok) {
    if (open) {
      const visitor = NextResponse.next();
      if (res && res.status >= 400 && res.status < 500 && res.status !== 429) visitor.cookies.delete(REFRESH_COOKIE); // it has ended: do not ask again on every page
      return visitor;
    }
    const signIn = new URL("/auth", req.url);
    signIn.searchParams.set("next", req.nextUrl.pathname);
    const redirect = NextResponse.redirect(signIn);
    redirect.cookies.delete(ACCESS_COOKIE);
    redirect.cookies.delete(REFRESH_COOKIE);
    return redirect;
  }

  const cookies = sessionCookies((await res.json()) as Session);
  for (const [name, value] of cookies) req.cookies.set(name, value); // so this request's pages see the new token
  const next = NextResponse.next({ request: { headers: req.headers } });
  for (const [name, value, options] of cookies) next.cookies.set(name, value, options);
  return next;
}

/** Every page but sign-in, signing links and short links; not files. */
export const config = { matcher: ["/((?!_next/|auth|sign/|s/|.*\\.[a-z0-9]+$).*)"] };
