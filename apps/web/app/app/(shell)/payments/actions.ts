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
  return { saved: "Refund recorded." };
}
