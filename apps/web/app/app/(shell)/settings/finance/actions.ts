"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../../action-form";
import { field, scaled, send } from "../../../send";

async function change(path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const res = await send(path, method, body);
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved };
}

export async function saveTaxSettings(_: FormState, form: FormData): Promise<FormState> {
  const limit = scaled(form, "discount_limit", 100, "Discount limit");
  if (typeof limit === "string") return { error: limit };
  return change(
    "/v1/settings/tax",
    "PUT",
    {
      gst_unregistered: form.get("gst_unregistered") === "yes",
      discount_limit_bps: limit,
      payment_terms_days: field(form, "payment_terms_days"),
      payment_details: field(form, "payment_details"),
      lut_number: field(form, "lut_number"),
      remind_buyers: form.get("remind_buyers") === "yes",
      margin_scheme: form.get("margin_scheme") === "yes",
    },
    "Saved.",
  );
}

export async function addRate(_: FormState, form: FormData): Promise<FormState> {
  const rate = scaled(form, "rate", 100, "Rate");
  if (typeof rate === "string") return { error: rate };
  const body = {
    hsn: field(form, "hsn"),
    description: field(form, "description"),
    rate_bps: rate,
    effective_from: field(form, "effective_from"),
    confirmed: form.get("confirmed") === "yes",
  };
  return change("/v1/settings/tax/rates", "POST", body, `Added the rate for HSN ${body.hsn}.`);
}

export async function removeRate(id: string, _: FormState) {
  return change(`/v1/settings/tax/rates/${id}`, "DELETE", undefined, "Removed.");
}
