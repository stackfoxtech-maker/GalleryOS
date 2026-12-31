"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "../../action-form";
import { field, send } from "../../send";

export async function placeHold(artworkId: string, contactId: string, copy: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send("/v1/holds", "POST", {
    artwork_id: artworkId,
    contact_id: contactId,
    until: field(form, "until"),
    note: field(form, "note"),
    copy,
    skip_waitlist: form.get("skip_waitlist") === "yes",
  });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  redirect(`/app/inventory/${artworkId}`);
}

export async function joinWaitlist(artworkId: string, contactId: string, _: FormState): Promise<FormState> {
  const res = await send("/v1/waitlist", "POST", { artwork_id: artworkId, contact_id: contactId });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  redirect(`/app/inventory/${artworkId}`);
}

async function change(path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const res = await send(path, method, body);
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved };
}

export async function extendHold(id: string, _: FormState, form: FormData) {
  return change(`/v1/holds/${id}/extend`, "POST", { until: field(form, "until") }, "Extended.");
}

export async function releaseHold(id: string, _: FormState) {
  return change(`/v1/holds/${id}/release`, "POST", undefined, "Released.");
}

export async function leaveWaitlist(id: string, _: FormState) {
  return change(`/v1/waitlist/${id}`, "DELETE", undefined, "Removed.");
}
