"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../lib/console";
import type { FormState } from "../../action-form";
import { messageOf } from "../../message-of";
import { field, send } from "../../send";

/** Moves an enquiry to a stage, or records that the gallery replied. */
export async function updateEnquiry(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { gallery } = await getContext();
  if (!gallery) redirect("/app/new");
  const body = form.get("replied") ? { replied: true } : { stage: String(form.get("stage") ?? "") };
  try {
    await api(`/v1/enquiries/${id}`, { tenant: gallery.id, method: "PATCH", body });
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) throw e;
    return { error: e.message };
  }
  revalidatePath("/app", "layout");
  return { saved: "replied" in body ? "Marked as replied." : "Stage saved." };
}

async function act(path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const { error } = await send(path, method, body);
  if (error) return { error };
  revalidatePath("/app", "layout");
  return { saved };
}

export async function reply(thread: string, _: FormState, form: FormData): Promise<FormState> {
  const message = await messageOf(form);
  if (typeof message === "string") return { error: message };
  if (/\{(name|work|gallery)\}/.test(message.body)) return { error: "Fill in what is in {curly brackets} first." };
  return act(`/v1/threads/${thread}/messages`, "POST", message, "Sent.");
}

export async function markRead(thread: string): Promise<void> {
  await send(`/v1/threads/${thread}/read`, "POST");
}

export const markSpam = async (thread: string, spam: boolean, _: FormState) => act(`/v1/threads/${thread}/spam`, "PUT", { spam }, spam ? "Marked as spam." : "Back in the inbox.");
export const assign = async (thread: string, _: FormState, form: FormData) => act(`/v1/threads/${thread}/advisor`, "PUT", { advisor_id: field(form, "advisor") || null }, "Saved.");
export const addNote = async (contact: string, _: FormState, form: FormData) => act(`/v1/contacts/${contact}/activities`, "POST", { kind: "note", body: field(form, "note") }, "Added.");
export const saveTemplate = async (_: FormState, form: FormData) => act("/v1/reply-templates", "POST", { name: field(form, "name"), body: field(form, "body") }, "Saved.");
export const deleteTemplate = async (id: string, _: FormState) => act(`/v1/reply-templates/${id}`, "DELETE", undefined, "Deleted.");
