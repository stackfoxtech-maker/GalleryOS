"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, safeNext, sendCode, sessionCookies, signOutSession, verifyCode, type Session } from "../../lib/auth";

export interface SignInState {
  step: "email" | "code";
  email?: string;
  error?: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** S-PUB-21, in two steps: send a one-time code to the email, then check the code and start the session. */
export async function signIn(_: SignInState, form: FormData): Promise<SignInState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return { step: "email", email, error: "Enter a valid email address." };

  const code = form.get("code");
  if (code === null) {
    const res = await sendCode(email);
    if (res.status === 429) return { step: "email", email, error: "Too many codes asked for. Wait a minute, then try again." };
    if (!res.ok) return { step: "email", email, error: "We could not send a code. Try again." };
    return { step: "code", email };
  }

  const digits = String(code).replace(/\s/g, "");
  if (!/^\d{6}$/.test(digits)) return { step: "code", email, error: "Enter the 6-digit code from the email." };
  const res = await verifyCode(email, digits, (await headers()).get("user-agent")?.slice(0, 500) ?? "");
  if (res.status === 429) return { step: "code", email, error: "Too many tries. Wait a minute, then try again." };
  if (!res.ok) return { step: "code", email, error: "That code is wrong or has expired." };

  const jar = await cookies();
  const last = jar.get(ACCESS_COOKIE)?.value; // confirming it is you starts a new session; the old one goes
  if (last) await signOutSession(last).catch(() => undefined);
  for (const [name, value, options] of sessionCookies((await res.json()) as Session)) jar.set(name, value, options);
  redirect(safeNext(form.get("next")));
}
