"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../action-form";
import { field, scaled, send } from "../../send";
import type { Action } from "./ask";

export async function askApproval(action: Action, entityId: string, more: Record<string, unknown>, _: FormState, form: FormData): Promise<FormState> {
  const body: Record<string, unknown> = { action, entity_id: entityId, reason: field(form, "reason"), ...more };
  if (action === "refund" || action === "price") {
    const amount = scaled(form, "amount", 100, "Amount");
    if (typeof amount === "string") return { error: amount };
    if (action === "price") body.retail_price_minor = amount;
    else Object.assign(body, { amount_minor: amount, key: field(form, "key"), method: field(form, "method"), day: field(form, "day"), reference: field(form, "reference") });
  }
  const res = await send("/v1/approvals", "POST", body);
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: "Sent. You get an email when it is decided." };
}

/** The button pressed says which: approve, reject or cancel. */
export async function decide(id: string, _: FormState, form: FormData): Promise<FormState> {
  const what = field(form, "do");
  if (!["approve", "reject", "cancel"].includes(what)) return { error: "Choose approve or reject" };
  if (what === "reject" && !field(form, "note")) return { error: "Say why you are rejecting it" };
  const res = await send(`/v1/approvals/${id}/${what}`, "POST", { note: field(form, "note") });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: "Done." };
}
