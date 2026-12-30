"use server";

import { cookies } from "next/headers";
import { ACCESS_COOKIE, needsRefresh, sendCode, sessionCookies, verifyCode, type Session } from "../../../lib/auth";

export interface EnquiryValues {
  name: string;
  email: string;
  phone: string;
  message: string;
  consent: boolean;
}

export interface EnquiryState {
  step: "details" | "code" | "sent";
  error?: string;
  /** What was typed, so it survives each step even without JavaScript. */
  values?: EnquiryValues;
}

/** The notice the form shows; the API refuses any other version (§12.7). */
const NOTICE_VERSION = "enq-1.0";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * S-PUB-03 enquire, signed out (§9 sequence): details, then a one-time code to the email, which also signs the
 * visitor in; someone already signed in skips the code. The email the gallery gets is the account's.
 */
export async function enquire(_: EnquiryState, form: FormData): Promise<EnquiryState> {
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const values: EnquiryValues = {
    name: field("name"),
    email: field("email").toLowerCase(),
    phone: field("phone"),
    message: field("message"),
    consent: form.get("consent") === "yes",
  };
  const details = (error: string): EnquiryState => ({ step: "details", error, values });
  if (form.get("edit") !== null) return { step: "details", values };
  if (!values.name) return details("Enter your name.");
  if (!values.message) return details("Write your question for the gallery.");
  if (values.message.length > 2000) return details("Keep the message under 2,000 characters.");
  if (!values.consent) return details("Tick the box so the gallery can answer you.");

  const jar = await cookies();
  let token = jar.get(ACCESS_COOKIE)?.value;
  if (needsRefresh(token)) {
    if (!EMAIL.test(values.email) || values.email.length > 254) return details("Enter a valid email address.");
    const code = form.get("code");
    if (code === null) {
      const res = await sendCode(values.email);
      if (res.status === 429) return details("Too many codes asked for. Wait a minute, then try again.");
      if (!res.ok) return details("We could not send a code. Try again.");
      return { step: "code", values };
    }
    const digits = String(code).replace(/\s/g, "");
    if (!/^\d{6}$/.test(digits)) return { step: "code", values, error: "Enter the 6-digit code from the email." };
    const res = await verifyCode(values.email, digits);
    if (res.status === 429) return { step: "code", values, error: "Too many tries. Wait a minute, then try again." };
    if (!res.ok) return { step: "code", values, error: "That code is wrong or has expired." };
    const session = (await res.json()) as Session;
    for (const [name, value, options] of sessionCookies(session)) jar.set(name, value, options);
    token = session.access_token;
  }

  const res = await fetch(`${process.env.API_URL}/v1/enquiries`, {
    method: "POST",
    cache: "no-store",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      artwork: field("artwork"),
      name: values.name,
      phone: values.phone,
      message: values.message,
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
    const problem = (await res.json().catch(() => null)) as { detail?: string; title?: string } | null;
    return details(res.status === 400 ? (problem?.detail ?? "Check the form and try again.") : (problem?.title ?? "We could not send it. Try again."));
  }
  return { step: "sent", values };
}
