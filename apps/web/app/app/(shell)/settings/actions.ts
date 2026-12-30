"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../lib/console";
import type { FormState } from "../../action-form";

/** Sends a console change to the API in the current gallery and turns a refusal into a message by the form. */
async function send(path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const { gallery } = await getContext();
  if (!gallery) redirect("/app/new");
  try {
    await api(path, { tenant: gallery.id, method, body });
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) throw e;
    return { error: e.status === 400 ? e.message : [e.problem?.title, e.problem?.detail].filter(Boolean).join(". ") };
  }
  revalidatePath("/app", "layout");
  return { saved };
}

const field = (form: FormData, name: string) => String(form.get(name) ?? "");

export async function saveSettings(_: FormState, form: FormData) {
  return send(
    "/v1/settings",
    "PUT",
    {
      name: field(form, "name"),
      legal_name: field(form, "legal_name"),
      pan: field(form, "pan"),
      currency: field(form, "currency"),
      languages: form.getAll("languages").map(String),
    },
    "Saved.",
  );
}

function location(form: FormData) {
  return { name: field(form, "name"), address: field(form, "address"), gstin: field(form, "gstin"), hours: field(form, "hours") };
}

export async function addLocation(_: FormState, form: FormData) {
  return send("/v1/locations", "POST", { kind: field(form, "kind"), ...location(form) }, "Location added.");
}

export async function saveLocation(id: string, _: FormState, form: FormData) {
  return send(`/v1/locations/${id}`, "PUT", location(form), "Saved.");
}

export async function invite(_: FormState, form: FormData) {
  return send(
    "/v1/invitations",
    "POST",
    {
      email: field(form, "email"),
      role: field(form, "role"),
      location_id: field(form, "location_id"),
      access_until: field(form, "access_until"),
    },
    `Invited ${field(form, "email")}. Ask them to sign in with that email to accept.`,
  );
}

export async function resendInvitation(id: string, _: FormState) {
  return send(`/v1/invitations/${id}/resend`, "POST", undefined, "Sent again. It is open for 7 more days.");
}

export async function revokeInvitation(id: string, _: FormState) {
  return send(`/v1/invitations/${id}/revoke`, "POST", undefined, "Cancelled.");
}

/** Saves a role from the select, or a status from the button pressed. */
export async function updateMember(id: string, _: FormState, form: FormData) {
  const status = form.get("status");
  return send(`/v1/members/${id}`, "PATCH", status ? { status } : { role: field(form, "role") }, "Saved.");
}
