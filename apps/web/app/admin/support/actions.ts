"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { TENANT_COOKIE } from "../../../lib/auth";
import { ApiError, api } from "../../../lib/console";
import { adminSend } from "../../../lib/admin";
import type { FormState } from "../../app/action-form";
import { field } from "../../app/send";

const refresh = () => revalidatePath("/admin", "layout");

export async function askAccess(tenant: string, _: FormState, form: FormData): Promise<FormState> {
  const emergency = form.get("emergency") === "yes";
  const res = await adminSend("/support-grants", { tenant_id: tenant, scopes: form.getAll("scopes").map(String), minutes: Number(field(form, "minutes")), ticket: field(form, "ticket"), reason: field(form, "reason"), emergency });
  if (res.error) return { error: res.error };
  refresh();
  redirect("/admin/support");
}

export async function confirmEmergency(id: string, _: FormState): Promise<FormState> {
  const res = await adminSend(`/support-grants/${id}/confirm`);
  if (res.error) return { error: res.error };
  refresh();
  return { saved: "Confirmed. The owners will get an email." };
}

export async function endAccess(id: string, _: FormState): Promise<FormState> {
  const res = await adminSend(`/support-grants/${id}/end`);
  if (res.error) return { error: res.error };
  refresh();
  return { saved: "Ended." };
}

/** Goes into the gallery's console, which then shows only what the owner allowed. */
export async function openGallery(id: string, _: FormState): Promise<FormState> {
  let gallery: string;
  try {
    gallery = (await api<{ gallery: string }>(`/v1/admin/support-grants/${id}/open`, { method: "POST" })).gallery;
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) throw e;
    return { error: e.problem?.title ?? e.message };
  }
  (await cookies()).set(TENANT_COOKIE, gallery, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  redirect("/app");
}

export async function leaveGallery(id: string) {
  (await cookies()).delete(TENANT_COOKIE);
  redirect(`/admin/support/${id}`);
}
