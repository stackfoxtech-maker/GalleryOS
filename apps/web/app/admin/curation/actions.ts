"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, api } from "../../../lib/console";
import { adminSend } from "../../../lib/admin";
import type { FormState } from "../../app/action-form";
import { field } from "../../app/send";

/** Starts the draft, from a version or from what is live, and opens it. */
export async function startDraft(from: string | null): Promise<FormState> {
  let id: string;
  try {
    id = (await api<{ id: string }>("/v1/admin/home/draft", { method: "POST", body: { from } })).id;
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) throw e;
    return { error: [e.problem?.title, e.problem?.detail].filter(Boolean).join(". ") };
  }
  redirect(`/admin/curation/${id}`);
}

const lines = (form: FormData, name: string) => field(form, name).split(/\s+/).filter(Boolean);
const place = (form: FormData, name: string) => Number(field(form, name)) || 999;

/** The buttons of the editor: save, or save and then publish. */
export async function saveDraft(id: string, modules: string[], slides: number, _: FormState, form: FormData): Promise<FormState> {
  const body = {
    revision: field(form, "revision"),
    note: field(form, "note"),
    modules: [...modules].sort((a, b) => place(form, `${a}_place`) - place(form, `${b}_place`)).map((m) => ({ id: m, hidden: form.get(`${m}_shown`) !== "yes" })),
    categories: Object.keys(Object.fromEntries(form))
      .filter((k) => k.startsWith("category_") && field(form, k))
      .sort((a, b) => place(form, a) - place(form, b))
      .map((k) => k.slice("category_".length)),
    hero: Array.from({ length: slides }, (_, i) => i)
      .filter((i) => field(form, `s${i}_link`))
      .sort((a, b) => place(form, `s${a}_place`) - place(form, `s${b}_place`))
      .map((i) => Object.fromEntries(["link", "headline", "city", "from", "until"].map((f) => [f, field(form, `s${i}_${f}`)]))),
    pins: lines(form, "pins"),
    excluded: lines(form, "excluded"),
  };
  const saved = await adminSend(`/home/${id}`, body);
  if (saved.error) return { error: saved.error };
  const what = field(form, "do");
  if (what === "publish" || what === "schedule") {
    const at = field(form, "at");
    if (what === "schedule" && !at) return { error: "Saved. Choose when it goes live, then schedule it." };
    const res = await adminSend(`/home/${id}/publish`, { revision: Number(body.revision) + 1, at: what === "schedule" ? at : null });
    if (res.error) {
      revalidatePath(`/admin/curation/${id}`);
      return { error: `Saved, but not published. ${res.error}` };
    }
    redirect("/admin/curation");
  }
  if (what === "preview") redirect(`/admin/curation/${id}/preview`);
  revalidatePath(`/admin/curation/${id}`);
  return { saved: "Saved. Visitors see it once it is published." };
}

export async function change(id: string, what: "discard" | "cancel" | "again"): Promise<FormState> {
  const res = await adminSend(`/home/${id}/${what}`);
  if (res.error) return { error: res.error };
  revalidatePath("/admin/curation");
  redirect("/admin/curation");
}
