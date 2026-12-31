"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, checkFactor, factorsOf, newFactor, removeFactor, safeNext, sessionCookies, type Session } from "../../../lib/auth";
import type { FormState } from "../action-form";
import { field } from "../send";

export interface SetUpState {
  /** Made but not confirmed yet: `qr` is a picture of what the app has to know, `secret` the same to type. */
  factor?: { id: string; qr: string; secret: string };
  error?: string;
}

/** The signed-in person's token and factors. */
async function mine() {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  const factors = token ? await factorsOf(token) : null;
  if (!token || !factors) redirect("/auth?next=/app/second-factor");
  return { token, factors };
}

async function keep(session: Session) {
  const jar = await cookies();
  for (const [name, value, options] of sessionCookies(session)) jar.set(name, value, options);
}

const digits = (form: FormData) => field(form, "code").replace(/\s/g, "");
const REFUSED = { wrong: "That code is wrong or has changed. Type the one showing now.", wait: "Too many tries. Wait a minute, then try again." };

/** First makes the factor and shows it, then switches it on once a code shows that the app has it. Other devices are signed out then. */
export async function setUp(state: SetUpState, form: FormData): Promise<SetUpState> {
  const { token, factors } = await mine();
  if (!form.has("code")) {
    for (const f of factors) if (f.status === "unverified") await removeFactor(token, f.id); // begun before and left
    const res = await newFactor(token, field(form, "name").slice(0, 60) || "My phone");
    const made = (await res.json()) as { id: string; totp: { qr_code: string; secret: string }; error_code?: string };
    if (made.error_code === "mfa_factor_name_conflict") return { error: "You have a device with this name. Choose another name." };
    if (made.error_code === "too_many_enrolled_mfa_factors") return { error: "You have as many devices as we keep. Remove one first." };
    if (!res.ok) return { error: "We could not start this. Try again." };
    return { factor: { id: made.id, qr: `data:image/svg+xml;base64,${Buffer.from(made.totp.qr_code).toString("base64")}`, secret: made.totp.secret } };
  }
  const session = await checkFactor(token, [field(form, "factor")], digits(form));
  if (typeof session === "string") return { ...state, error: REFUSED[session] };
  await keep(session);
  redirect(safeNext(form.get("next")));
}

/** Asks for a code again, so an open browser alone cannot take the second step away. */
export async function remove(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { token, factors } = await mine();
  const session = await checkFactor(token, factors.filter((f) => f.status === "verified").map((f) => f.id), digits(form));
  if (typeof session === "string") return { error: REFUSED[session] };
  await keep(session);
  const res = await removeFactor(session.access_token, id);
  if (!res.ok) return { error: "We could not remove it. Try again." };
  redirect("/app/second-factor");
}
