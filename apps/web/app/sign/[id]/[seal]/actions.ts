"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import type { FormState } from "../../../app/action-form";
import { field } from "../../../app/send";

async function answer(path: string, body: unknown): Promise<FormState> {
  const res = await fetch(`${process.env.API_URL}/v1/sign/${path}`, {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json", "user-agent": (await headers()).get("user-agent")?.slice(0, 500) ?? "" },
    body: JSON.stringify(body),
  });
  if (res.status >= 500) throw new Error(`sign: API returned ${res.status}`);
  if (!res.ok) {
    const problem = (await res.json().catch(() => null)) as { title?: string; detail?: string } | null;
    return { error: [problem?.title, problem?.detail].filter(Boolean).join(". ") || "That did not work. Try again." };
  }
  revalidatePath("/sign/[id]/[seal]", "page");
  return { saved: "Thank you." };
}

const link = (id: string, seal: string) => `${encodeURIComponent(id)}/${encodeURIComponent(seal)}`;

export async function sign(id: string, seal: string, sha256: string, _: FormState, form: FormData): Promise<FormState> {
  if (!field(form, "name")) return { error: "Type your full name." };
  if (form.get("agree") !== "yes") return { error: "Tick the box to sign." };
  return answer(`${link(id, seal)}/sign`, { name: field(form, "name"), sha256 });
}

export async function decline(id: string, seal: string, _: FormState, form: FormData): Promise<FormState> {
  if (!field(form, "reason")) return { error: "Say why, so the gallery can change it." };
  return answer(`${link(id, seal)}/decline`, { reason: field(form, "reason") });
}
