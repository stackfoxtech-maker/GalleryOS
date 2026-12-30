import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../lib/console";

/** Calls the API in the current gallery, for server actions; a refusal becomes a message by the form. */
export async function send<T>(path: string, method: string, body?: unknown): Promise<{ data?: T; error?: string }> {
  const { gallery } = await getContext();
  if (!gallery) redirect("/app/new");
  try {
    return { data: await api<T>(path, { tenant: gallery.id, method, body }) };
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) throw e;
    return { error: e.status === 400 ? e.message : [e.problem?.title, e.problem?.detail].filter(Boolean).join(". ") };
  }
}

export const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
