"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../../action-form";
import { field, send } from "../../../send";
import { documentOf } from "../../../upload-document";

const PAGE = "/app/profile/verification";

export async function addDocument(_: FormState, form: FormData): Promise<FormState> {
  const document = await documentOf(form);
  if (typeof document === "string") return { error: document };
  const res = await send("/v1/verification/documents", "POST", document);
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
