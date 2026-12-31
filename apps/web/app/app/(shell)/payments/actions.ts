"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "../../action-form";
import { field, scaled, send } from "../../send";

function money(form: FormData) {
  const amount = scaled(form, "amount", 100, "Amount");
  if (typeof amount === "string") return { error: amount };
  return { body: { key: field(form, "key"), amount_minor: amount, method: field(form, "method"), day: field(form, "day"), reference: field(form, "reference") } };
}

export async function recordPayment(invoiceId: string, _: FormState, form: FormData): Promise<FormState> {
  const { body, error } = money(form);
  if (error) return { error };
  const res = await send<{ id: string }>("/v1/payments", "POST", { ...body, invoice_id: invoiceId, note: field(form, "note") });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  redirect(`/app/payments/${res.data!.id}`);
}

export async function refundPayment(paymentId: string, _: FormState, form: FormData): Promise<FormState> {
  const { body, error } = money(form);
  if (error) return { error };
  const res = await send(`/v1/payments/${paymentId}/refunds`, "POST", { ...body, reason: field(form, "reason") });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: "Refund saved." };
}

export async function createLink(invoiceId: string, _: FormState, form: FormData): Promise<FormState> {
  const amount = scaled(form, "amount", 100, "Amount");
  if (typeof amount === "string") return { error: amount };
  const res = await send("/v1/payment-links", "POST", { invoice_id: invoiceId, amount_minor: amount, days: Number(field(form, "days")), email_buyer: field(form, "email_buyer") === "yes" });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: "The link is ready." };
}

const LINK_STATE: Record<string, string> = { open: "Not paid yet.", paid: "Paid.", expired: "The link has expired.", cancelled: "The link is cancelled." };

export async function changeLink(linkId: string, action: "check" | "cancel", _: FormState): Promise<FormState> {
  const res = await send<{ status: string }>(`/v1/payment-links/${linkId}/${action}`, "POST");
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: LINK_STATE[res.data!.status] ?? "Done." };
}

export async function resolveItem(id: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send(`/v1/payment-links/unmatched/${id}/resolve`, "POST", { note: field(form, "note") });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: "Cleared." };
}
