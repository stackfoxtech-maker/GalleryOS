"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, needsRefresh, safeNext, sendCode, sessionCookies, verifyCode, type Session } from "../../../../lib/auth";
import { signUp, unfinished, welcome } from "../../../../lib/sign-up";

export interface EnquiryValues {
  name: string;
  email: string;
  phone: string;
  message: string;
  waitlist: boolean;
  consent: boolean;
  adult: boolean;
}

export interface EnquiryState {
  step: "details" | "code" | "sent";
  error?: string;
  /** What was typed, so it survives each step even without JavaScript. */
  values?: EnquiryValues;
  /** The email a code was last sent to: going back to edit and on again reuses that code. */
  sentTo?: string;
  note?: string;
}

/** The notice the form shows; the API refuses any other version (§12.7). */
const NOTICE_VERSION = "enq-1.0";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * S-PUB-03 enquire about a work and S-PUB-05 message a gallery, signed out (§9 sequence): details, then a one-time code to the email, which also signs the
 * visitor in; someone already signed in skips the code. The email the gallery gets is the account's.
 */
export async function enquire(_: EnquiryState, form: FormData): Promise<EnquiryState> {
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const values: EnquiryValues = {
    name: field("name"),
    email: field("email").toLowerCase(),
    phone: field("phone"),
    message: field("message"),
    waitlist: form.get("waitlist") === "yes",
    consent: form.get("consent") === "yes",
    adult: form.get("adult") === "yes",
  };
  const sentTo = field("sent_to") || undefined;
  const details = (error: string): EnquiryState => ({ step: "details", error, values, sentTo });
  if (form.get("edit") !== null) return { step: "details", values, sentTo };
  if (!values.name) return details("Enter your name.");
  if (!values.message) return details("Write your question for the gallery.");
  if (values.message.length > 2000) return details("Keep the message under 2,000 characters.");
  if (!values.consent) return details("Tick the box so the gallery can answer you.");

  const jar = await cookies();
  let token = jar.get(ACCESS_COOKIE)?.value;
  if (needsRefresh(token)) {
    if (!values.adult) return details("You must be 18 or older. A parent or guardian can write to the gallery for you.");
    if (!EMAIL.test(values.email) || values.email.length > 254) return details("Enter a valid email address.");
    const code = form.get("code");
    const resend = form.get("resend") !== null;
    if (code === null || resend) {
      // A code works for an hour, and Supabase allows one a minute: reuse it unless the email changed or they ask.
      if (sentTo === values.email && !resend) return { step: "code", values, sentTo };
      const res = await sendCode(values.email);
      const again = (error: string): EnquiryState => (resend ? { step: "code", values, sentTo, error } : details(error));
      if (res.status === 429) return again("Too many codes asked for. Wait a minute, then try again.");
      if (!res.ok) return again("We could not send a code. Try again.");
      return { step: "code", values, sentTo: values.email, ...(resend && { note: "We sent a new code." }) };
    }
    const wrong = (error: string): EnquiryState => ({ step: "code", values, sentTo, error });
    const digits = String(code).replace(/\s/g, "");
    if (!/^\d{6}$/.test(digits)) return wrong("Enter the 6-digit code from the email.");
    const res = await verifyCode(values.email, digits, (await headers()).get("user-agent")?.slice(0, 500) ?? "");
    if (res.status === 429) return wrong("Too many tries. Wait a minute, then try again.");
    if (!res.ok) return wrong("That code is wrong or has expired.");
    const session = (await res.json()) as Session;
    for (const [name, value, options] of sessionCookies(session)) jar.set(name, value, options);
    token = session.access_token;
    await signUp(token, { adult: true, feed_history: false }); // for someone new; an earlier answer stands
  }

  const res = await fetch(`${process.env.API_URL}/v1/enquiries`, {
    method: "POST",
    cache: "no-store",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      artwork: field("artwork") || undefined,
      gallery: field("gallery") || undefined,
      name: values.name,
      phone: values.phone,
      message: values.message,
      waitlist: values.waitlist,
      via: field("via") || undefined,
      share_contact: true,
      notice_version: NOTICE_VERSION,
    }),
  });
  if (res.status === 401) {
    jar.delete(ACCESS_COOKIE);
    return details("Your sign-in has ended. Send again and we will email you a new code.");
  }
  if (!res.ok) {
    const problem = (await res.json().catch(() => null)) as { code?: string; detail?: string; title?: string } | null;
    if (unfinished(problem?.code)) redirect(welcome(safeNext(field("artwork") ? `/artwork/${field("artwork")}` : `/g/${field("gallery")}/visit`)));
    return details(res.status === 400 ? (problem?.detail ?? "Check the form and try again.") : (problem?.title ?? "We could not send it. Try again."));
  }
  return { step: "sent", values };
}
