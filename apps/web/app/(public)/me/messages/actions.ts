"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { asPerson, sendAsPerson } from "../../../../lib/visitor";
import type { FormState } from "../../../app/action-form";
import { messageOf } from "../../../app/message-of";
import { field } from "../../../app/send";

const HERE = "/me/messages";
const e = encodeURIComponent;

export async function answer(id: string, _: FormState, form: FormData): Promise<FormState> {
  const message = await messageOf(form);
  if (typeof message === "string") return { error: message };
  const { data, error } = await sendAsPerson<{ held: boolean }>(`/me/threads/${e(id)}/messages`, `${HERE}/${id}`, message);
  if (error) return { error };
  revalidatePath(HERE, "layout");
  return { saved: data!.held ? "Sent. Messages with links wait until we have looked at them." : "Sent." };
}

export async function markRead(id: string): Promise<void> {
  await asPerson(`/me/threads/${e(id)}/read`, `${HERE}/${id}`, "POST");
  revalidatePath(HERE);
}

export async function leave(id: string, _: FormState): Promise<FormState> {
  const { error } = await sendAsPerson(`/me/threads/${e(id)}`, HERE, undefined, "DELETE");
  if (error) return { error };
  revalidatePath(HERE);
  redirect(HERE);
}

/** S-ACC-02 "ask about several works at once": one message in one conversation for each gallery. */
export async function askAbout(_: FormState, form: FormData): Promise<FormState> {
  const artworks = form.getAll("artwork").map(String);
  if (!artworks.length) return { error: "Choose at least one work." };
  if (form.get("consent") !== "yes") return { error: "Tick the box so the galleries can answer you." };
  const { error } = await sendAsPerson("/enquiries", `${HERE}/new`, {
    artworks,
    name: field(form, "name"),
    phone: field(form, "phone"),
    message: field(form, "message"),
    share_contact: true,
    notice_version: "enq-1.0",
  });
  if (error) return { error };
  revalidatePath(HERE);
  redirect(HERE);
}
