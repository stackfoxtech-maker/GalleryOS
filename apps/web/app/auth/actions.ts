"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, HALF_COOKIE, checkFactor, factorsOf, halfCookie, safeNext, sendCode, sessionCookies, signOutSession, verifyCode, type Factor, type Session } from "../../lib/auth";
import { signUp, welcome, type SignUpState } from "../../lib/sign-up";

export interface SignInState {
  step: "email" | "code" | "second";
  email?: string;
  error?: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What the authenticator shows, when it looks like one. */
const sixDigits = (form: FormData, name: string) => /^\d{6}$/.exec(String(form.get(name) ?? "").replace(/\s/g, ""))?.[0];

/** S-PUB-21: send a one-time code to the email, check it and start the session. People with a second factor type their authenticator's code in between. */
export async function signIn(_: SignInState, form: FormData): Promise<SignInState> {
  if (form.has("second")) return secondStep(form);
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return { step: "email", email, error: "Enter a valid email address." };

  const code = form.get("code");
  if (code === null) {
    const res = await sendCode(email);
    if (res.status === 429) return { step: "email", email, error: "Too many codes asked for. Wait a minute, then try again." };
    if (!res.ok) return { step: "email", email, error: "We could not send a code. Try again." };
    return { step: "code", email };
  }

  const digits = sixDigits(form, "code");
  if (!digits) return { step: "code", email, error: "Enter the 6-digit code from the email." };
  const res = await verifyCode(email, digits, (await headers()).get("user-agent")?.slice(0, 500) ?? "");
  if (res.status === 429) return { step: "code", email, error: "Too many tries. Wait a minute, then try again." };
  if (!res.ok) return { step: "code", email, error: "That code is wrong or has expired." };

  const session = (await res.json()) as Session & { user?: { factors?: Factor[] } };
  if (session.user?.factors?.some((f) => f.status === "verified")) {
    (await cookies()).set(...halfCookie(session.access_token));
    return { step: "second", email };
  }
  return start(session, form, true);
}

/** Also "confirm it is you" for someone already signed in, who needs no email then. */
async function secondStep(form: FormData): Promise<SignInState> {
  const jar = await cookies();
  const half = jar.get(HALF_COOKIE)?.value;
  const token = half ?? jar.get(ACCESS_COOKIE)?.value;
  const factors = token ? await factorsOf(token) : null;
  if (!token || !factors) return { step: "email", error: "That took too long. Start again with your email." };
  const code = sixDigits(form, "second");
  if (!code) return { step: "second", error: "Enter the 6 digits your authenticator app shows." };
  const session = await checkFactor(token, factors.filter((f) => f.status === "verified").map((f) => f.id), code);
  if (session === "wait") return { step: "second", error: "Too many tries. Wait a minute, then try again." };
  if (session === "wrong") return { step: "second", error: "That code is wrong or has changed. Type the one showing now." };
  return start(session, form, Boolean(half));
}

async function start(session: Session, form: FormData, isNew: boolean): Promise<never> {
  const jar = await cookies();
  const last = isNew && jar.get(ACCESS_COOKIE)?.value; // confirming it is you by email starts a new session; the old one goes
  if (last) await signOutSession(last).catch(() => undefined);
  jar.delete({ name: HALF_COOKIE, path: "/auth" });
  for (const [name, value, options] of sessionCookies(session)) jar.set(name, value, options);
  const next = safeNext(form.get("next"));
  const res = await signUp(session.access_token).catch(() => null); // when this fails, the page they open sends them there
  redirect(res?.ok && !((await res.json()) as SignUpState).adult ? welcome(next) : next);
}
