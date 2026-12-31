"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "../../action-form";
import { field, send } from "../../send";

/** A draft that starts from one work or one show. */
export async function startPost(from: "artwork_id" | "show_id", id: string, _: FormState): Promise<FormState> {
  const res = await send<{ id: string }>("/v1/posts", "POST", { [from]: id });
  if (res.error) return { error: res.error };
  redirect(`/app/posts/${res.data!.id}`);
}

export async function setAutomatic(on: boolean, _: FormState): Promise<FormState> {
  const res = await send("/v1/posts/automatic", "PUT", { on });
  if (res.error) return { error: res.error };
  revalidatePath("/app/posts");
  return { saved: on ? "Automatic posts are on." : "Automatic posts are off." };
}

async function change(id: string, path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const res = await send(`/v1/posts/${id}${path}`, method, body);
  if (res.error) return { error: res.error };
  revalidatePath(`/app/posts/${id}`);
  return { saved };
}

export async function savePost(id: string, _: FormState, form: FormData) {
  return change(id, "", "PUT", Object.fromEntries(["type", "body", "show_id", "ai_declaration", "version"].map((n) => [n, field(form, n)])), "Saved.");
}

export async function tagWork(id: string, artworkId: string, on: boolean, _: FormState) {
  return change(id, `/works/${artworkId}`, on ? "PUT" : "DELETE", undefined, on ? "Added." : "Removed.");
}

export async function limitComments(id: string, _: FormState, form: FormData) {
  return change(id, "/comments", "PUT", { from: field(form, "from") }, "Saved.");
}

export async function publishPost(id: string, _: FormState) {
  return change(id, "/publish", "POST", undefined, "Published.");
}

export async function removePost(id: string, _: FormState) {
  return change(id, "", "DELETE", undefined, "Removed.");
}
