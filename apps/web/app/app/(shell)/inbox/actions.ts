"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../lib/console";
import type { FormState } from "../../action-form";

/** Moves an enquiry to a stage, or records that the gallery replied. */
export async function updateEnquiry(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { gallery } = await getContext();
  if (!gallery) redirect("/app/new");
  const body = form.get("replied") ? { replied: true } : { stage: String(form.get("stage") ?? "") };
  try {
    await api(`/v1/enquiries/${id}`, { tenant: gallery.id, method: "PATCH", body });
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) throw e;
    return { error: e.message };
  }
  revalidatePath("/app", "layout");
  return { saved: "replied" in body ? "Marked as replied." : "Stage saved." };
}
