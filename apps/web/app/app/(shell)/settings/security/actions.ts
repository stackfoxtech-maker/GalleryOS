"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../../action-form";
import { send } from "../../../send";

export async function setAlerts(_: FormState, form: FormData): Promise<FormState> {
  const res = await send("/v1/audit/alerts", "PUT", { kinds: form.getAll("kinds") });
  if (res.error) return { error: res.error };
  revalidatePath("/app/settings/security");
  return { saved: "Saved. All owners get an email about this change." };
}

export async function endSession(id: string, _: FormState): Promise<FormState> {
  const res = await send(`/v1/sessions/${id}/end`, "POST");
  if (res.error) return { error: res.error };
  revalidatePath("/app/settings/security");
  return { saved: "Signed out." };
}
