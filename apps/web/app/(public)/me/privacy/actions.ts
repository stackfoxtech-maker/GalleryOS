"use server";

import { revalidatePath } from "next/cache";
import { sendAsPerson } from "../../../../lib/visitor";
import type { FormState } from "../../../app/action-form";
import { field } from "../../../app/send";

const HERE = "/me/privacy";
const e = encodeURIComponent;

async function act(path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const { error } = await sendAsPerson(path, HERE, body, method);
  if (error) return { error };
  revalidatePath(HERE);
  return { saved };
}

export async function saveNews(gallery: string, _: FormState, form: FormData): Promise<FormState> {
  for (const purpose of ["email_marketing", "whatsapp_marketing"]) {
    const { error } = await sendAsPerson(`/me/galleries/${e(gallery)}/news`, HERE, { purpose, on: form.get(purpose) === "yes" }, "PUT");
    if (error) return { error };
  }
  revalidatePath(HERE);
  return { saved: "Saved." };
}

export async function takeBack(gallery: string, _: FormState, form: FormData): Promise<FormState> {
  if (form.get("sure") !== "yes") return { error: "Tick the box first." };
  return act(`/me/galleries/${e(gallery)}`, "DELETE", undefined, "Done.");
}

export const rename = async (_: FormState, form: FormData) => act("/me", "PATCH", { name: field(form, "name") }, "Saved.");

export const saveFeed = async (_: FormState, form: FormData) => act("/me/feed-history", "PUT", { on: form.get("feed_history") === "yes" }, "Saved.");

export const saveMail = async (_: FormState, form: FormData) =>
  act(
    "/me/mail",
    "PUT",
    {
      muted: ["messages", "enquiries", "reminders"].filter((k) => form.get(k) !== "yes"),
      quiet_from: form.get("quiet") === "yes" ? field(form, "quiet_from") || "none" : null,
      quiet_until: field(form, "quiet_until"),
      timezone: field(form, "timezone"),
      quiet_all: form.get("quiet_all") === "yes",
    },
    "Saved.",
  );

export async function deleteAccount(_: FormState, form: FormData): Promise<FormState> {
  if (form.get("sure") !== "yes") return { error: "Tick the box first." };
  return act("/me", "DELETE", undefined, "We will delete your account.");
}
export const keepAccount = async (_: FormState) => act("/me/keep", "POST", undefined, "You keep your account.");
