"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../../action-form";
import { field, send } from "../../../send";

const PAGE = "/app/profile/verification";

export async function addDocument(_: FormState, form: FormData): Promise<FormState> {
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose a file." };
  if (file.size > 3 * 1024 * 1024) return { error: "The file is larger than 3 MB." };
  const content = Buffer.from(await file.arrayBuffer()).toString("base64");
  const res = await send("/v1/verification/documents", "POST", { kind: field(form, "kind"), file_name: file.name, content });
  if (res.error) return { error: res.error };
  revalidatePath(PAGE);
  return { saved: "Added." };
}

export async function removeDocument(id: string, _: FormState): Promise<FormState> {
  const res = await send(`/v1/verification/documents/${id}`, "DELETE");
  if (res.error) return { error: res.error };
  revalidatePath(PAGE);
  return { saved: "Removed." };
}

export async function submitVerification(_: FormState, form: FormData): Promise<FormState> {
  const res = await send("/v1/verification/submit", "POST", { note: field(form, "note") });
  if (res.error) return { error: res.error };
  revalidatePath(PAGE);
  return { saved: "Sent. We will email you the answer." };
}
