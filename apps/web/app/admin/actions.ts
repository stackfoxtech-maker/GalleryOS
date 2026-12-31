"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminSend } from "../../lib/admin";
import type { FormState } from "../app/action-form";
import { field } from "../app/send";

export async function setSuspended(id: string, suspend: boolean, _: FormState, form: FormData): Promise<FormState> {
  const res = await adminSend(`/tenants/${id}/${suspend ? "suspend" : "restore"}`, { reason: field(form, "reason") });
  if (res.error) return { error: res.error };
  revalidatePath("/admin", "layout");
  return { saved: suspend ? "Suspended. The owners will get an email." : "Restored. The owners will get an email." };
}

/** The buttons of the review form carry the outcome. */
export async function decide(path: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await adminSend(`${path}/decision`, { outcome: field(form, "outcome"), checks: form.getAll("checks").map(String), note: field(form, "note"), version: field(form, "version") });
  if (res.error) return { error: res.error };
  revalidatePath("/admin", "layout");
  redirect("/admin/verification");
}

export async function takeRequest(id: string, _: FormState): Promise<FormState> {
  const res = await adminSend(`/verification/${id}/take`);
  if (res.error) return { error: res.error };
  revalidatePath("/admin", "layout");
  return { saved: "You are checking this one." };
}
