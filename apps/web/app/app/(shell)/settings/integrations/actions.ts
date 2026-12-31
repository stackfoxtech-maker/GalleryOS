"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../../action-form";
import { field, send } from "../../../send";

const done = (saved: string): FormState => {
  revalidatePath("/app", "layout");
  return { saved };
};

export async function connectRazorpay(_: FormState, form: FormData): Promise<FormState> {
  const { error } = await send("/v1/integrations/razorpay", "POST", { key_id: field(form, "key_id"), key_secret: field(form, "key_secret") });
  return error ? { error } : done("Connected.");
}

export async function newWebhookSecret(): Promise<FormState> {
  const { data, error } = await send<{ secret: string }>("/v1/integrations/razorpay/webhook-secret", "POST");
  return error ? { error } : done(`Copy this secret now, it is not shown again: ${data!.secret}`);
}

export async function checkRazorpay(): Promise<FormState> {
  const { error } = await send("/v1/integrations/razorpay/check", "POST");
  return error ? { error } : done("Links and settlements are up to date.");
}

export async function disconnectRazorpay(_: FormState, form: FormData): Promise<FormState> {
  if (field(form, "sure") !== "yes") return { error: "Tick the box first" };
  const { error } = await send("/v1/integrations/razorpay/disconnect", "POST");
  return error ? { error } : done("Disconnected.");
}
