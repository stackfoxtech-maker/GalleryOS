"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "../../action-form";
import { field, send, told } from "../../send";
import type { Contact } from "./contact-fields";

const commas = (form: FormData, name: string) => field(form, name).split(",").map((v) => v.trim()).filter(Boolean);

const body = (form: FormData) => ({
  full_name: field(form, "full_name"),
  email: field(form, "email"),
  phone: field(form, "phone"),
  types: form.getAll("types").map(String),
  tags: commas(form, "tags"),
  interests: commas(form, "interests"),
  budget_band: field(form, "budget_band"),
  advisor_id: field(form, "advisor_id"),
});

export async function createContact(_: FormState, form: FormData): Promise<FormState> {
  const res = await send<{ id: string }>("/v1/contacts", "POST", body(form));
  if (res.error) return { error: res.error };
  redirect(`/app/contacts/${res.data!.id}`); // where possible duplicates show
}

export async function saveContact(id: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send(`/v1/contacts/${id}`, "PUT", body(form));
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: "Saved." };
}

export async function logActivity(id: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send(`/v1/contacts/${id}/activities`, "POST", { kind: field(form, "kind"), body: field(form, "body") });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/contacts/${id}`);
  return { saved: "Added to the timeline." };
}

/** An advisor and tags for the ticked contacts. */
export async function changeContacts(ids: string[], _: FormState, form: FormData): Promise<FormState> {
  const advisor = field(form, "advisor_id");
  const change = { ...(advisor && { advisor_id: advisor === "none" ? null : advisor }), add_tags: commas(form, "add_tags"), remove_tags: commas(form, "remove_tags") };
  const res = await send<{ results: { name: string; error: string | null }[] }>("/v1/contacts/bulk", "POST", { ids, ...change });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return told(res.data!.results.map((r) => ({ title: r.name, error: r.error })), "contact", "changed");
}

export async function noteConsent(id: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send(`/v1/contacts/${id}/consents`, "POST", { purpose: field(form, "purpose"), agreed: field(form, "agreed") === "yes", how: field(form, "how") });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: "Noted." };
}

/** With `done`, clears it. */
export async function setFollowUp(id: string, done: boolean, _: FormState, form: FormData): Promise<FormState> {
  const res = await send(`/v1/contacts/${id}/follow-up`, "PUT", done ? {} : { on: field(form, "on"), note: field(form, "note") });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: done ? "Done. Set another date if there is more to do." : "Saved." };
}

/** Merges `from` into `id`. For each field the form says which of the two to keep; types, tags and interests are joined. */
export async function mergeContacts(id: string, from: string, _: FormState, form: FormData): Promise<FormState> {
  const [kept, other] = await Promise.all([send<Contact>(`/v1/contacts/${id}`, "GET"), send<Contact>(`/v1/contacts/${from}`, "GET")]);
  if (!kept.data || !other.data) return { error: kept.error ?? other.error };
  const [a, b] = [kept.data, other.data];
  const pick = (name: "full_name" | "email" | "phone" | "budget_band" | "advisor_id") => (form.get(name) === "other" ? b : a)[name];
  const res = await send(`/v1/contacts/${id}/merge`, "POST", {
    from,
    full_name: pick("full_name"),
    email: pick("email"),
    phone: pick("phone"),
    budget_band: pick("budget_band"),
    advisor_id: pick("advisor_id"),
    types: [...a.types, ...b.types],
    tags: [...a.tags, ...b.tags],
    interests: [...a.interests, ...b.interests],
  });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  redirect(`/app/contacts/${id}`);
}
