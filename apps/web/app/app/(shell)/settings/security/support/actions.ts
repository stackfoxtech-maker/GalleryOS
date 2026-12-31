"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../../../action-form";
import { send } from "../../../../send";

export async function allowSupport(id: string, _: FormState): Promise<FormState> {
  const res = await send(`/v1/support-grants/${id}/allow`, "POST");
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: "Allowed. You can end it at any moment." };
}

export async function endSupport(id: string, _: FormState): Promise<FormState> {
  const res = await send(`/v1/support-grants/${id}/end`, "POST");
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: "Done. They have no access." };
}
