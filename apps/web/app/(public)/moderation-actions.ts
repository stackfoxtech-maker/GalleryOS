"use server";

import { revalidatePath } from "next/cache";
import { sendAsPerson } from "../../lib/visitor";
import type { FormState } from "../app/action-form";
import { field } from "../app/send";

const e = encodeURIComponent;

export async function report(type: string, target: string, _: FormState, form: FormData): Promise<FormState> {
  const { error } = await sendAsPerson("/reports", `/report/${type}/${target}`, { type, target, reason: field(form, "reason"), note: field(form, "note") });
  return error ? { error } : { saved: "Thank you. We have your report and will look at it." };
}

export async function comment(post: string, parent: string | null, _: FormState, form: FormData): Promise<FormState> {
  const { error, data } = await sendAsPerson<{ held: boolean }>(`/posts/${e(post)}/comments`, `/p/${post}`, { parent_id: parent, name: field(form, "name"), body: field(form, "body") });
  if (error) return { error };
  revalidatePath(`/p/${post}`);
  return { saved: data?.held ? "Sent. Comments with links wait until we have looked at them." : "Added." };
}

export async function deleteComment(post: string, id: string, _: FormState): Promise<FormState> {
  const { error } = await sendAsPerson(`/comments/${e(id)}`, `/p/${post}`, undefined, "DELETE");
  revalidatePath(`/p/${post}`);
  return error ? { error } : { saved: "Deleted." };
}

export async function appeal(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { error } = await sendAsPerson(`/decisions/${e(id)}/appeal`, `/appeal/${id}`, { statement: field(form, "statement"), declared: form.get("declared") === "on" });
  if (error) return { error };
  revalidatePath(`/appeal/${id}`);
  return { saved: "Sent." };
}
