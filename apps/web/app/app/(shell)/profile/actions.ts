"use server";

import { revalidatePath } from "next/cache";
import { DAYS } from "../../../(public)/g/[slug]/gallery";
import type { FormState } from "../../action-form";
import { field, send } from "../../send";

function places(form: FormData) {
  const count = Math.min(11, Number(field(form, "places")) || 0);
  return Array.from({ length: count }, (_, i) => {
    const get = (name: string) => field(form, `place${i}_${name}`);
    const closed = Array.from({ length: Number(get("closures")) || 0 }, (_, n) => ({ from: get(`from${n}`), to: get(`to${n}`), reason: get(`reason${n}`) }));
    return {
      id: get("id"),
      remove: get("remove") === "yes",
      name: get("name"),
      address: get("address"),
      pin: get("pin"),
      city: get("city"),
      timezone: get("timezone"),
      hours: Object.fromEntries(DAYS.map(([day]) => [day, [get(`${day}_open`), get(`${day}_close`)]])),
      closed: closed.filter((c) => c.from || c.to || c.reason),
      access: form.getAll(`place${i}_access`).map(String),
    };
  })
    .filter((p) => !p.remove && (p.id || p.name || p.address))
    .map(({ remove: _, ...p }) => p);
}

export async function saveProfile(_: FormState, form: FormData): Promise<FormState> {
  const text = Object.fromEntries(["version", "name", "also_known", "city", "about", "phone", "email", "website", "whatsapp", "instagram", "cover_alt"].map((n) => [n, field(form, n)]));
  const res = await send<{ waits: boolean }>("/v1/gallery-profile", "PUT", {
    ...text,
    specialisms: field(form, "specialisms").split(",").map((s) => s.trim()).filter(Boolean),
    by_appointment: form.get("by_appointment") === "yes",
    highlights: form.getAll("highlights").map(String),
    places: places(form),
  });
  if (res.error) return { error: res.error };
  revalidatePath("/app/profile");
  return { saved: res.data!.waits ? "Saved. The new name or address shows once Gallery OS has checked it. Everything else is live." : "Saved." };
}

export async function moveProfile(to: "submit" | "withdraw", _: FormState): Promise<FormState> {
  const res = await send(`/v1/gallery-profile/${to}`, "POST");
  if (res.error) return { error: res.error };
  revalidatePath("/app/profile");
  return { saved: to === "submit" ? "Sent for review." : "Back to a draft." };
}

export async function presignPicture() {
  return send<{ url: string; fields: Record<string, string> }>("/v1/gallery-profile/media/presign", "POST");
}

export async function savePicture(kind: "cover" | "logo", upload: Record<string, unknown>) {
  const res = await send(`/v1/gallery-profile/${kind}`, "PUT", upload);
  revalidatePath("/app/profile");
  return res;
}

export async function removePicture(kind: "cover" | "logo", _: FormState): Promise<FormState> {
  const res = await savePicture(kind, {});
  return res.error ? { error: res.error } : { saved: "Removed." };
}
