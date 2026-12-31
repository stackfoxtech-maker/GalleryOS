"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "../../action-form";
import { field, scaled, send } from "../../send";

/** Who names an amount, how much and until when. */
function named(form: FormData): { body?: Record<string, unknown>; error?: string } {
  const amount = scaled(form, "amount", 100, "Amount");
  if (typeof amount === "string") return { error: amount };
  return { body: { by: field(form, "by"), amount_minor: amount, until: field(form, "until"), note: field(form, "note") } };
}

export async function makeOffer(artworkId: string, contactId: string, copy: string, _: FormState, form: FormData): Promise<FormState> {
  const { body, error } = named(form);
  if (error) return { error };
  const res = await send<{ id: string }>("/v1/offers", "POST", { ...body, artwork_id: artworkId, contact_id: contactId, copy });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  redirect(`/app/offers/${res.data!.id}`);
}

async function answer(id: string, what: string, body: Record<string, unknown>, saved: string): Promise<FormState> {
  const res = await send(`/v1/offers/${id}/${what}`, "POST", body);
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved };
}

export async function counterOffer(id: string, move: string, _: FormState, form: FormData): Promise<FormState> {
  const { body, error } = named(form);
  return error ? { error } : answer(id, "counter", { ...body, move }, "Added.");
}

export async function acceptOffer(id: string, move: string, _: FormState, form: FormData): Promise<FormState> {
  return answer(id, "accept", { move, hold_days: field(form, "hold_days"), skip_waitlist: form.get("skip_waitlist") === "yes" }, "Agreed.");
}

export async function declineOffer(id: string, move: string, _: FormState, form: FormData): Promise<FormState> {
  return answer(id, "decline", { move, by: field(form, "by"), note: field(form, "note") }, "Closed.");
}

export async function invoiceOffer(id: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send<{ id: string }>(`/v1/offers/${id}/invoice`, "POST", { kind: field(form, "kind") });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  redirect(`/app/invoices/${res.data!.id}`);
}
