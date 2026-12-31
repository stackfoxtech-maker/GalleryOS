"use server";

import { revalidatePath } from "next/cache";
import type { FormState } from "../../../action-form";
import { send } from "../../../send";

export async function createExport(kind: string, _: FormState): Promise<FormState> {
  const res = await send("/v1/exports", "POST", { kind });
  if (res.error) return { error: res.error };
  revalidatePath("/app/settings/data");
  return { saved: "Ready to download below." };
}
