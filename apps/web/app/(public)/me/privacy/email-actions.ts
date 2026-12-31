"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { REFRESH_COOKIE, askEmailChange, confirmEmailChange, refreshSession, sessionCookies, signOutSession, type Session } from "../../../../lib/auth";
import { asPerson, visitorToken } from "../../../../lib/visitor";

export interface ChangeEmailState {
  step: "email" | "codes";
  /** The new address. */
  email?: string;
  /** Which of the two codes was right already: Supabase takes each once. */
  old?: boolean;
  new?: boolean;
  error?: string;
  saved?: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const digits = (form: FormData, name: string) => /^\d{6}$/.exec(String(form.get(name) ?? "").replace(/\s/g, ""))?.[0];

/**
 * Supabase changes the address once both codes are right, and a trigger copies it to our users table.
 * It never says whether the new address has an account (S-PUB-21): then no code comes, and the form says what that can mean.
 */
export async function changeEmail(state: ChangeEmailState, form: FormData): Promise<ChangeEmailState> {
  const token = await visitorToken();
  if (!token) redirect("/auth?next=/me/privacy");
  if (form.has("stop")) return { step: "email" };

  if (state.step === "email") {
    const email = String(form.get("new_email") ?? "").trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) return { step: "email", email, error: "Enter a valid email address." };
    if (email === (await asPerson<{ email: string }>("/me/privacy", "/me/privacy"))!.email.toLowerCase()) return { step: "email", email, error: "You sign in with this one already." };
    const res = await askEmailChange(token, email);
    if (res.status === 429) return { step: "email", email, error: "Too many codes asked for. Wait a minute, then try again." };
    if (res.ok || ((await res.json()) as { error_code?: string }).error_code === "email_exists") return { step: "codes", email };
    return { step: "email", email, error: "We could not send the codes. Check the address and try again." };
  }

  const device = (await headers()).get("user-agent")?.slice(0, 500) ?? "";
  const now = (await asPerson<{ email: string }>("/me/privacy", "/me/privacy"))!.email;
  const next = { ...state, error: undefined };
  let session: Session | undefined;
  for (const [which, address, name] of [["old", now, "old address"], ["new", state.email!, "new address"]] as const) {
    if (next[which]) continue;
    const code = digits(form, `${which}_code`);
    if (!code) return { ...next, error: `Enter the 6 digits sent to the ${name}.` };
    const res = await confirmEmailChange(address, code, device);
    if (res.status === 429) return { ...next, error: "Too many tries. Wait a minute, then try again." };
    if (!res.ok) return { ...next, error: `The code from the ${name} is wrong or has expired.` };
    next[which] = true;
    const answer = (await res.json()) as Partial<Session>;
    if (answer.access_token) session = answer as Session;
  }
  if (!session) return { step: "email", error: "That did not work. Ask for new codes." };
  // The session that Supabase starts here has not used the authenticator, so the one they have goes on, renewed to carry the new address.
  await signOutSession(session.access_token).catch(() => undefined);
  const jar = await cookies();
  const renewed = await refreshSession(jar.get(REFRESH_COOKIE)?.value ?? "").catch(() => null);
  if (renewed?.ok) for (const [name, value, options] of sessionCookies((await renewed.json()) as Session)) jar.set(name, value, options);
  revalidatePath("/me/privacy");
  return { step: "email", saved: "Done. Sign in with the new address from now on." };
}
