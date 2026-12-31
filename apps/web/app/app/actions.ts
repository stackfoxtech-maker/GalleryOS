"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, PLACE_COOKIE, REFRESH_COOKIE, TENANT_COOKIE, safeNext, signOutSession } from "../../lib/auth";
import { ApiError, api, getContext, type GallerySummary } from "../../lib/console";
import type { FormState } from "./action-form";

const remember = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 } as const;

/**
 * Opens another of the user's galleries, or another location of this one. Every page reloads from the API, so nothing
 * from the last gallery stays. A location is kept on the device: the tablet in the store starts with the store.
 */
export async function switchGallery(form: FormData) {
  const id = String(form.get("gallery") ?? "");
  const { galleries, gallery } = await getContext();
  const jar = await cookies();
  if (id !== gallery?.id && galleries.some((g) => g.id === id)) {
    jar.set(TENANT_COOKIE, id, remember);
    jar.delete(PLACE_COOKIE);
  } else if (gallery) {
    const place = String(form.get("place") ?? "");
    if (gallery.locations.some((l) => l.id === place)) jar.set(PLACE_COOKIE, place, remember);
    else jar.delete(PLACE_COOKIE);
  }
  redirect("/app");
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(ACCESS_COOKIE)?.value;
  if (token) await signOutSession(token).catch(() => undefined); // the cookies go either way
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
  jar.delete(TENANT_COOKIE);
  jar.delete(PLACE_COOKIE);
  redirect("/auth");
}

export interface CreateGalleryState {
  name?: string;
  error?: string;
}

export async function createGallery(_: CreateGalleryState, form: FormData): Promise<CreateGalleryState> {
  const name = String(form.get("name") ?? "").trim();
  let gallery: GallerySummary;
  try {
    gallery = await api<GallerySummary>("/v1/galleries", { method: "POST", body: { name } });
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) return { name, error: "Enter the gallery's name, 2 to 100 characters." };
    if (e instanceof ApiError && e.problem?.code === "switched_off") return { name, error: `${e.problem.title}. ${e.problem.detail}` };
    throw e;
  }
  (await cookies()).set(TENANT_COOKIE, gallery.id, remember);
  redirect(safeNext(form.get("next")));
}

/** S-SET-02: the invitee joins the gallery and opens it. */
export async function acceptInvitation(id: string, _: FormState): Promise<FormState> {
  let joined: { gallery_id: string };
  try {
    joined = await api(`/v1/me/invitations/${id}/accept`, { method: "POST" });
  } catch (e) {
    if (e instanceof ApiError && e.status < 500) return { error: [e.problem?.title, e.problem?.detail].filter(Boolean).join(". ") };
    throw e;
  }
  (await cookies()).set(TENANT_COOKIE, joined.gallery_id, remember);
  redirect("/app");
}
