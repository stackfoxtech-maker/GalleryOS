"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../../action-form";
import { send } from "../../../send";

export async function setCopies(_: FormState, form: FormData): Promise<FormState> {
  const every = String(form.get("every") ?? "") || null;
  const res = await send("/v1/exports/rules/copies", "PUT", { every });
  if (res.error) return { error: res.error };
  revalidatePath("/app/settings/data");
  return { saved: every ? "Saved. We email you when the first copy is ready, within the hour." : "Saved. No more copies." };
}

export async function setContacts(_: FormState, form: FormData): Promise<FormState> {
  const years = Number(form.get("years")) || null;
  const res = await send("/v1/exports/rules/contacts", "PUT", { years });
  if (res.error) return { error: res.error };
  revalidatePath("/app/settings/data");
  return { saved: years ? "Saved. Nothing is deleted before the day below." : "Saved. Contacts stay until somebody deletes them." };
}

export async function createExport(kind: string, _: FormState): Promise<FormState> {
  const res = await send("/v1/exports", "POST", { kind });
  if (res.error) return { error: res.error };
  revalidatePath("/app/settings/data");
  return { saved: "Ready to download below." };
}
