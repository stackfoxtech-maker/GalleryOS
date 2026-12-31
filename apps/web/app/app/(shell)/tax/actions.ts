"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../action-form";
import { field, send } from "../../send";

export async function lockMonth(month: string, _: FormState, form: FormData): Promise<FormState> {
  if (field(form, "filed") !== "yes") return { error: "Tick the box once the returns are filed." };
  const res = await send(`/v1/reports/tax/${month}/lock`, "POST");
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: "Locked." };
}
