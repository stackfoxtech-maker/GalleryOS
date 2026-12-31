import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../lib/console";
import type { FormState } from "./action-form";

/** Calls the API in the current gallery, for server actions; a refusal becomes a message by the form. Steps that need a fresh sign-in ask for it, then return to the page. */
export async function send<T>(path: string, method: string, body?: unknown): Promise<{ data?: T; error?: string }> {
  const { gallery } = await getContext();
  if (!gallery) redirect("/app/new");
  try {
    return { data: await api<T>(path, { tenant: gallery.id, method, body }) };
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) throw e;
    if (e.problem?.code === "step_up_required") {
      const from = (await headers()).get("referer");
      redirect(`/auth?confirm=1&next=${encodeURIComponent(from ? new URL(from).pathname : "/app")}`);
    }
    return { error: e.status === 400 ? e.message : [e.problem?.title, e.problem?.detail].filter(Boolean).join(". ") };
  }
}

export const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** "12.5" in a unit to whole minor units ("cm" to mm is 10, rupees to paise is 100). Empty is null. */
export function scaled(form: FormData, name: string, factor: number, label: string): number | null | string {
  const raw = field(form, name).replace(/,/g, "");
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return `${label} must be a number`;
  return Math.round(n * factor);
}

/** What became of several rows: "3 works moved. Dawn stays as it was: It is with Asha." */
export function told(results: { title: string; error: string | null }[], what: string, done: string): FormState {
  const stayed = results.filter((r) => r.error).map((r) => `${r.title} stays as it was: ${r.error}.`);
  const good = results.length - stayed.length;
  const text = [good > 0 && `${good} ${good === 1 ? what : `${what}s`} ${done}.`, ...stayed].filter(Boolean).join(" ");
  return good ? { saved: text } : { error: text };
}
