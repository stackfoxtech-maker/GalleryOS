"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../action-form";
import { messageOf } from "../../message-of";
import { field, send } from "../../send";

export async function addFile(record: string, id: string, _: FormState, form: FormData): Promise<FormState> {
  const read = await messageOf(form);
  if (typeof read === "string") return { error: read };
  if (!read.file) return { error: "Choose a file." };
  const { error } = await send("/v1/files", "POST", { record, record_id: id, label: field(form, "label"), file: read.file });
  if (error) return { error };
  revalidatePath("/app", "layout");
  return { saved: "Added." };
}

export async function removeFile(id: string, _: FormState): Promise<FormState> {
  const { error } = await send(`/v1/files/${id}`, "DELETE");
  if (error) return { error };
  revalidatePath("/app", "layout");
  return { saved: "Removed." };
}
