"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../action-form";
import { field, send } from "../../send";
import { documentOf } from "../../upload-document";

async function change(slug: string, path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const res = await send(`/v1/listings/${encodeURIComponent(slug)}/claim${path}`, method, body);
  if (res.error) return { error: res.error };
  revalidatePath(`/app/claim/${slug}`);
  return { saved };
}

export async function addDocument(slug: string, _: FormState, form: FormData): Promise<FormState> {
  const document = await documentOf(form);
  return typeof document === "string" ? { error: document } : change(slug, "/documents", "POST", document, "Added.");
}

export async function removeDocument(slug: string, id: string, _: FormState): Promise<FormState> {
  return change(slug, `/documents/${id}`, "DELETE", undefined, "Removed.");
}

export async function sendClaim(slug: string, _: FormState, form: FormData): Promise<FormState> {
  return change(slug, "", "POST", { note: field(form, "note") }, "Sent. We will email you the answer.");
}

export async function withdrawClaim(slug: string, _: FormState): Promise<FormState> {
  return change(slug, "/withdraw", "POST", {}, "Withdrawn.");
}
