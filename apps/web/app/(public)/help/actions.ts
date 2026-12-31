"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { visitorToken } from "../../../lib/visitor";
import type { FormState } from "../../app/action-form";
import { field } from "../../app/send";

async function post<T>(path: string, body: unknown): Promise<{ data?: T; error?: string }> {
  const token = await visitorToken();
  const res = await fetch(`${process.env.API_URL}/v1/grievances${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
  if (res.ok) return { data: await res.json() };
  if (res.status >= 500) throw new Error(`grievances: API returned ${res.status}`);
  const problem = (await res.json()) as { title: string; detail?: string };
  return { error: res.status === 400 ? (problem.detail ?? problem.title) : [problem.title, problem.detail].filter(Boolean).join(". ") };
}

export async function sendComplaint(_: FormState, form: FormData): Promise<FormState> {
  const body = Object.fromEntries(["kind", "url", "body", "name", "email", "phone"].map((n) => [n, field(form, n)]));
  const res = await post<{ number: string }>("", { ...body, declared: form.get("declared") === "on" });
  if (res.error) return { error: res.error };
  redirect(`/help/ticket?number=${res.data!.number}`);
}

export async function appealTicket(number: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await post(`/${encodeURIComponent(number)}/appeal`, { text: field(form, "text") });
  if (res.error) return { error: res.error };
  revalidatePath("/help/ticket");
  return { saved: "Sent." };
}
