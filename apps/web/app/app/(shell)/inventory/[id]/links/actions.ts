"use server";

import { revalidatePath } from "next/cache";
import { ABOUT, usual, type About } from "../../../../../../lib/links";
import type { FormState } from "../../../../action-form";
import { field, send } from "../../../../send";

/** Empty means as usual for this kind of link. New captions replace the ones there; none leaves them. */
async function details(kind: About, form: FormData) {
  const role = field(form, "role");
  const file = form.get("captions_file");
  return {
    role,
    title: field(form, "title"),
    caption: field(form, "caption"),
    language: field(form, "language"),
    transcript: field(form, "transcript"),
    cover_media_id: field(form, "cover_media_id") || null,
    visibility: field(form, "visibility") || usual(kind, role),
    rights_basis: field(form, "rights_basis"),
    ...(form.get("no_captions") ? { captions: null } : file instanceof File && file.size > 0 ? { captions: await file.slice(0, 200_001).text() } : {}),
  };
}

async function act(kind: About, id: string, path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const { error } = await send(path, method, body);
  if (error) return { error };
  revalidatePath(`${ABOUT[kind].page}/${id}`, "layout");
  return { saved };
}

export const addLink = async (kind: About, id: string, _: FormState, form: FormData) => act(kind, id, `/v1/${kind}/${id}/links`, "POST", { url: field(form, "url"), ...(await details(kind, form)) }, "Added.");
export const saveLink = async (kind: About, id: string, link: string, _: FormState, form: FormData) => act(kind, id, `/v1/links/${link}`, "PUT", await details(kind, form), "Saved.");
export const moveLink = async (kind: About, id: string, link: string, _: FormState, form: FormData) => act(kind, id, `/v1/links/${link}/move`, "POST", { to: field(form, "to") }, "Moved.");
export const permitLink = async (kind: About, id: string, link: string, permitted: boolean, _: FormState) => act(kind, id, `/v1/links/${link}/${permitted ? "permit" : "withdraw"}`, "POST", undefined, permitted ? "Permitted." : "Taken off every public page.");
export const removeLink = async (kind: About, id: string, link: string, _: FormState) => act(kind, id, `/v1/links/${link}`, "DELETE", undefined, "Removed.");

export async function presignFile(kind: About, id: string) {
  return send<{ url: string; fields: Record<string, string> }>(`/v1/${kind}/${id}/links/presign`, "POST");
}
export async function addFile(kind: About, id: string, file: Record<string, unknown>, form: FormData): Promise<FormState> {
  return act(kind, id, `/v1/${kind}/${id}/links`, "POST", { file, ...(await details(kind, form)) }, "Added.");
}
