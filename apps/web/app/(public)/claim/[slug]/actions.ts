"use server";

import type { FormState } from "../../../app/action-form";

/** §9.3: a gallery that does not want its listing asks here, without an account. */
export async function askRemoval(slug: string, _: FormState, form: FormData): Promise<FormState> {
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const res = await fetch(`${process.env.API_URL}/v1/public/galleries/${encodeURIComponent(slug)}/removal`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: field("email"), reason: field("reason") }),
  });
  if (res.ok) return { saved: "We have your request and will look at it." };
  if (res.status === 400) return { error: "Check the email address, or leave it empty." };
  if (res.status === 404) return { error: "This listing is already gone." };
  throw new Error(`removal: API returned ${res.status}`);
}
