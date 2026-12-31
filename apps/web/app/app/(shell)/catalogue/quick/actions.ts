"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { FormState } from "../../../action-form";
import { send } from "../../../send";

/** Saves the document exactly as it was shown; the button decides whether its reader also gets the link. */
export async function make(body: Record<string, unknown>, sha256: string, _: FormState, form: FormData): Promise<FormState> {
  const { data, error } = await send<{ id: string }>("/v1/publications/quick", "POST", { ...body, sha256, send: form.get("do") === "send" });
  if (error) return { error };
  redirect(`/app/catalogue/quick/${data!.id}`);
}

export async function withdraw(id: string): Promise<FormState> {
  const { error } = await send(`/v1/publications/${id}/withdraw`, "POST");
  if (error) return { error };
  revalidatePath(`/app/catalogue/quick/${id}`);
  return {};
}
