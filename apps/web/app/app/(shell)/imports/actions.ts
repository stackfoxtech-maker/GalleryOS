"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "../../action-form";
import { field, send } from "../../send";

export async function uploadImport(kind: string, _: FormState, form: FormData): Promise<FormState> {
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose a CSV file" };
  if (file.size > 4_000_000) return { error: "This file is over 4 MB. Split it into smaller files" };
  const bytes = await file.arrayBuffer();
  // Excel's plain "CSV" is Windows-1252; its "CSV UTF-8" is UTF-8.
  let csv: string;
  try {
    csv = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    csv = new TextDecoder("windows-1252").decode(bytes);
  }
  const res = await send<{ id: string }>("/v1/imports", "POST", { kind, file_name: file.name, csv });
  if (res.error) return { error: res.error };
  redirect(`/app/imports/${res.data!.id}`);
}

export async function saveMapping(id: string, _: FormState, form: FormData): Promise<FormState> {
  const mapping: Record<string, string> = {};
  for (const [name, value] of form) if (name.startsWith("map-") && value !== "") mapping[name.slice(4)] = String(value);
  const res = await send(`/v1/imports/${id}/mapping`, "PUT", { mapping, unit: field(form, "unit"), status: field(form, "status") });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/imports/${id}`);
  return { saved: "Checked again." };
}

export async function runImport(id: string, rows: number, _: FormState): Promise<FormState> {
  const res = await send<{ created: number }>(`/v1/imports/${id}/run`, "POST", { rows });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: `Imported ${res.data!.created}.` };
}

export async function undoImport(id: string, _: FormState): Promise<FormState> {
  const res = await send(`/v1/imports/${id}/undo`, "POST");
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: "Undone." };
}
