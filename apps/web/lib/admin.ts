import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { ApiError, api } from "./console";

export type StaffRole = "PSA" | "VER" | "TNS" | "SUP" | "PCUR" | "PFIN";

/** Reads /v1/admin as a member of the platform's staff. Everyone else, and a missing record, is a 404. */
export async function adminApi<T>(path: string): Promise<T> {
  try {
    return await api<T>(`/v1/admin${path}`);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
}

export const staff = cache(() => adminApi<{ name: string; roles: StaffRole[]; waiting: number; claims: number; moderation: number; grievances: number }>("/me"));

/** A change by staff, for server actions; a refusal becomes a message by the form. Some ask for a fresh sign-in first. */
export async function adminSend(path: string, body?: unknown): Promise<{ error?: string }> {
  try {
    await api(`/v1/admin${path}`, { method: "POST", body });
    return {};
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) throw e;
    if (e.problem?.code === "step_up_required") {
      const from = (await headers()).get("referer");
      redirect(`/auth?confirm=1&next=${encodeURIComponent(from ? new URL(from).pathname : "/admin")}`);
    }
    return { error: e.status === 400 ? e.message : [e.problem?.title, e.problem?.detail].filter(Boolean).join(". ") };
  }
}

export const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** Time until a deadline, e.g. "1 hour 20 minutes left". */
export function left(iso: string): string {
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60_000);
  const n = Math.abs(minutes);
  const [h, m] = [Math.floor(n / 60), n % 60];
  const span = n >= 2880 ? `${Math.floor(n / 1440)} days` : [h && `${h} ${h === 1 ? "hour" : "hours"}`, h < 6 && `${m} ${m === 1 ? "minute" : "minutes"}`].filter(Boolean).join(" ");
  return minutes < 0 ? `Late by ${span}` : `${span} left`;
}

/** How long something has waited, e.g. "3 days". */
export function waited(iso: string): string {
  const hours = Math.floor((Date.now() - Date.parse(iso)) / 3_600_000);
  if (hours < 1) return "under an hour";
  if (hours < 48) return hours === 1 ? "1 hour" : `${hours} hours`;
  return `${Math.floor(hours / 24)} days`;
}
