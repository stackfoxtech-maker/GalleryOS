"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sendAsPerson } from "../../../lib/visitor";
import type { FormState } from "../../app/action-form";
import { field } from "../../app/send";

const e = encodeURIComponent;
const HERE = "/me/saves";

async function act(path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const { error } = await sendAsPerson(path, HERE, body, method);
  if (error) return { error };
  revalidatePath(HERE);
  return { saved };
}

export const changeSave = async (slug: string, _: FormState, form: FormData) => act(`/me/saves/${e(slug)}`, "PATCH", { board: field(form, "board") || null, note: field(form, "note") }, "Saved.");
export const unsave = async (slug: string, _: FormState) => act(`/me/saves/${e(slug)}`, "DELETE", undefined, "Removed.");
export const forgetGone = async (_: FormState) => act("/me/saves", "DELETE", undefined, "Removed.");
export const renameBoard = async (id: string, _: FormState, form: FormData) => act(`/me/boards/${e(id)}`, "PATCH", { name: field(form, "name") }, "Renamed.");
export const shareBoard = async (id: string, _: FormState, form: FormData) => act(`/me/boards/${e(id)}/share`, "POST", { days: field(form, "days") }, "The link is ready.");
export const unshareBoard = async (id: string, _: FormState) => act(`/me/boards/${e(id)}/share`, "DELETE", undefined, "The link no longer works.");

export async function createBoard(_: FormState, form: FormData): Promise<FormState> {
  const { data, error } = await sendAsPerson<{ id: string }>("/me/boards", HERE, { name: field(form, "name") });
  if (error) return { error };
  revalidatePath(HERE);
  redirect(`${HERE}?board=${data!.id}`);
}

export async function deleteBoard(id: string, _: FormState): Promise<FormState> {
  const { error } = await sendAsPerson(`/me/boards/${e(id)}`, HERE, undefined, "DELETE");
  if (error) return { error };
  revalidatePath(HERE);
  redirect(HERE);
}
