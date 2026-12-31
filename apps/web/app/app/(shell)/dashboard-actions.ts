"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { FormState } from "../action-form";
import { send } from "../send";
import { FIGURES_COOKIE } from "./dashboard";

/** None ticked: back to those of the role. */
export async function chooseFigures(form: FormData) {
  const chosen = form.getAll("figure").map(String).slice(0, 4).join(",");
  const jar = await cookies();
  if (chosen) jar.set(FIGURES_COOKIE, chosen, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/app", maxAge: 60 * 60 * 24 * 365 });
  else jar.delete({ name: FIGURES_COOKIE, path: "/app" });
  redirect("/app");
}

/** Gets back to someone on another day, about the same thing. */
export async function snooze(contact: string, on: string, note: string | null, _: FormState): Promise<FormState> {
  const { error } = await send(`/v1/contacts/${contact}/follow-up`, "PUT", { on, note });
  if (error) return { error };
  revalidatePath("/app", "layout");
  return { saved: "Moved." };
}
