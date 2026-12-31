"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../action-form";
import { field, send } from "../../send";

/** The same place and name give the same link again. */
export async function addShareLink(type: string, id: string, _: FormState, form: FormData): Promise<FormState> {
  const name = field(form, "name");
  const placement = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || null;
  if (name && !placement) return { error: "Write the name in English letters or digits" };
  const res = await send<{ url: string }>("/v1/short-links", "POST", { target_type: type, target_id: id, channel: field(form, "channel"), placement });
  if (res.error) return { error: res.error };
  revalidatePath("/app/share");
  return { saved: `Ready: ${res.data!.url}` };
}
