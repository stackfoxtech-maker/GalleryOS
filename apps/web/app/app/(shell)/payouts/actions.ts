"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "../../action-form";
import { field, scaled, send } from "../../send";

async function change(path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const res = await send(`/v1/payouts/${path}`, method, body);
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved };
}

export async function preparePayout(payeeId: string, due: number, _: FormState, form: FormData): Promise<FormState> {
  const adjustments: unknown[] = [];
  for (let i = 0; form.has(`adjust-${i}-text`); i++) {
    const [description, amount] = [field(form, `adjust-${i}-text`), scaled(form, `adjust-${i}-amount`, 100, `Line ${i + 1}: amount`)];
    if (typeof amount === "string") return { error: amount };
    if (!description && !amount) continue;
    if (!description || !amount) return { error: `Line ${i + 1} needs both a description and an amount.` };
    adjustments.push({ description, amount_minor: field(form, `adjust-${i}-kind`) === "add" ? amount : -amount });
  }
  const tds = scaled(form, "tds", 100, "TDS");
  if (typeof tds === "string") return { error: tds };
  const res = await send<{ id: string }>("/v1/payouts", "POST", { payee_id: payeeId, due_minor: due, adjustments, tds_bps: tds ?? 0, tds_section: field(form, "tds_section") });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  redirect(`/app/payouts/${res.data!.id}`);
}

export async function holdSale(lineId: string, _: FormState, form: FormData): Promise<FormState> {
  if (form.has("reason") && !field(form, "reason")) return { error: "Say why" };
  return change(`sales/${lineId}/hold`, "PUT", { reason: field(form, "reason") }, "Saved.");
}

export async function changeBankDetails(payeeId: string, _: FormState, form: FormData) {
  const body = Object.fromEntries(["holder_name", "number", "ifsc", "pan", "reason"].map((name) => [name, field(form, name)]));
  return change(`payees/${payeeId}/bank-details`, "POST", body, "Sent for approval. Until then nothing changes.");
}

export async function askAgain(id: string) {
  return change(`${id}/ask`, "POST", {}, "Asked again.");
}

export async function recordPaid(id: string, _: FormState, form: FormData) {
  return change(`${id}/paid`, "POST", { method: field(form, "method"), day: field(form, "day"), reference: field(form, "reference") }, "Recorded.");
}

export async function cancelPayout(id: string, _: FormState, form: FormData) {
  return change(`${id}/cancel`, "POST", { reason: field(form, "reason") }, "Cancelled.");
}
