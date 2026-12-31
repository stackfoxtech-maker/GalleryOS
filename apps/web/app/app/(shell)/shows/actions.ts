"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "../../action-form";
import { field, send } from "../../send";

const FIELDS = ["title", "starts_on", "ends_on", "preview_on", "opening_at", "curator", "statement", "credits", "place_id", "venue_name", "venue_address", "venue_city", "venue_timezone", "version"];
const body = (form: FormData) => Object.fromEntries(FIELDS.filter((n) => form.has(n)).map((n) => [n, field(form, n)]));

export async function createShow(_: FormState, form: FormData): Promise<FormState> {
  const res = await send<{ id: string }>("/v1/exhibitions", "POST", body(form));
  if (res.error) return { error: res.error };
  redirect(`/app/shows/${res.data!.id}`);
}

async function change(id: string, path: string, method: string, data: unknown, saved: string): Promise<FormState> {
  const res = await send<{ warnings?: string[] }>(`/v1/exhibitions/${id}${path}`, method, data);
  if (res.error) return { error: res.error };
  revalidatePath(`/app/shows/${id}`);
  return { saved: [saved, ...(res.data?.warnings ?? []).map((w) => `${w}.`)].join(" ") };
}

export async function saveShow(id: string, _: FormState, form: FormData) {
  return change(id, "", "PUT", body(form), "Saved.");
}

export async function addWork(id: string, artworkId: string, _: FormState, form: FormData) {
  return change(id, "/works", "POST", { artwork_id: artworkId, copy: field(form, "copy") || "1" }, "Added.");
}

export async function changeWork(id: string, editionId: string, _: FormState, form: FormData) {
  const what = field(form, "do");
  return what === "remove" ? change(id, `/works/${editionId}`, "DELETE", undefined, "Removed.") : change(id, `/works/${editionId}/move`, "POST", { to: what }, "Moved.");
}

export async function act(id: string, action: "publish" | "unpublish" | "cancel", _: FormState) {
  return change(id, `/${action}`, "POST", undefined, { publish: "Published.", unpublish: "Taken off the public site.", cancel: "Cancelled." }[action]);
}
