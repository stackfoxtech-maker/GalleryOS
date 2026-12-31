"use server";

import { revalidatePath } from "next/cache";
import { ROLES } from "../../../../../../lib/links";
import type { FormState } from "../../../../action-form";
import { field, send } from "../../../../send";

/** Empty means as usual for this kind of link. New captions replace the ones there; none leaves them. */
async function details(form: FormData) {
  const role = field(form, "role");
  const file = form.get("captions_file");
  return {
    role,
    title: field(form, "title"),
    caption: field(form, "caption"),
    language: field(form, "language"),
    transcript: field(form, "transcript"),
    cover_media_id: field(form, "cover_media_id") || null,
    visibility: field(form, "visibility") || ROLES[role]?.usual,
    rights_basis: field(form, "rights_basis"),
    ...(form.get("no_captions") ? { captions: null } : file instanceof File && file.size > 0 ? { captions: await file.slice(0, 200_001).text() } : {}),
  };
}

async function act(work: string, path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const { error } = await send(path, method, body);
  if (error) return { error };
  revalidatePath(`/app/inventory/${work}`, "layout");
  return { saved };
}

export const addLink = async (work: string, _: FormState, form: FormData) => act(work, `/v1/artworks/${work}/links`, "POST", { url: field(form, "url"), ...(await details(form)) }, "Added.");
export const saveLink = async (work: string, id: string, _: FormState, form: FormData) => act(work, `/v1/links/${id}`, "PUT", await details(form), "Saved.");
export const moveLink = async (work: string, id: string, _: FormState, form: FormData) => act(work, `/v1/links/${id}/move`, "POST", { to: field(form, "to") }, "Moved.");
export const permitLink = async (work: string, id: string, permitted: boolean, _: FormState) => act(work, `/v1/links/${id}/${permitted ? "permit" : "withdraw"}`, "POST", undefined, permitted ? "Permitted." : "Taken off every public page.");
export const removeLink = async (work: string, id: string, _: FormState) => act(work, `/v1/links/${id}`, "DELETE", undefined, "Removed.");

export async function presignFile(work: string) {
  return send<{ url: string; fields: Record<string, string> }>(`/v1/artworks/${work}/links/presign`, "POST");
}
export async function addFile(work: string, file: Record<string, unknown>, form: FormData): Promise<FormState> {
  return act(work, `/v1/artworks/${work}/links`, "POST", { file, ...(await details(form)) }, "Added.");
}
