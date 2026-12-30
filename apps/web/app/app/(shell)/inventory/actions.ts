"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../lib/console";
import type { FormState } from "../../action-form";

async function tenant() {
  const { gallery } = await getContext();
  if (!gallery) redirect("/app/new");
  return gallery.id;
}

const message = (e: ApiError) => (e.status === 400 ? e.message : [e.problem?.title, e.problem?.detail].filter(Boolean).join(". "));

/** Calls the API in the current gallery; a refusal becomes a message by the form. */
async function send<T>(path: string, method: string, body?: unknown): Promise<{ data?: T; error?: string }> {
  try {
    return { data: await api<T>(path, { tenant: await tenant(), method, body }) };
  } catch (e) {
    if (!(e instanceof ApiError) || e.status >= 500) throw e;
    return { error: message(e) };
  }
}

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** "12.5" in a unit to whole minor units ("cm" to mm is 10, rupees to paise is 100). Empty is null. */
function scaled(form: FormData, name: string, factor: number, label: string): number | null | string {
  const raw = field(form, name).replace(/,/g, "");
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return `${label} must be a number`;
  return Math.round(n * factor);
}

function artworkBody(form: FormData): { body?: Record<string, unknown>; error?: string } {
  const numbers = {
    height_mm: scaled(form, "height_cm", 10, "Height"),
    width_mm: scaled(form, "width_cm", 10, "Width"),
    depth_mm: scaled(form, "depth_cm", 10, "Depth"),
    retail_price_minor: scaled(form, "price", 100, "Price"),
    cost_price_minor: scaled(form, "cost", 100, "Cost"),
  };
  const error = Object.values(numbers).find((v) => typeof v === "string");
  if (error) return { error: error as string };
  const body: Record<string, unknown> = { ...numbers };
  for (const name of ["artist_id", "inventory_no", "title", "year_made", "medium", "about", "category", "edition_size", "status", "ownership", "price_visibility", "ai_declaration"]) {
    body[name] = field(form, name);
  }
  // Without price permission the form has no price fields; the API keeps the stored prices.
  if (!form.has("price")) delete body.retail_price_minor;
  if (!form.has("cost")) delete body.cost_price_minor;
  return { body };
}

export async function createArtwork(_: FormState, form: FormData): Promise<FormState> {
  const { body, error } = artworkBody(form);
  if (error) return { error };
  const res = await send<{ id: string }>("/v1/artworks", "POST", body);
  if (res.error) return { error: res.error };
  redirect(`/app/inventory/${res.data!.id}`);
}

export async function saveArtwork(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { body, error } = artworkBody(form);
  if (error) return { error };
  const res = await send(`/v1/artworks/${id}`, "PUT", { ...body, version: field(form, "version") });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/inventory/${id}`);
  return { saved: "Saved." };
}

export async function setPublished(id: string, publish: boolean, _: FormState): Promise<FormState> {
  const res = await send(`/v1/artworks/${id}/${publish ? "publish" : "unpublish"}`, "POST");
  if (res.error) return { error: res.error };
  revalidatePath(`/app/inventory/${id}`);
  return { saved: publish ? "Published." : "Taken off the public site." };
}

export async function makeQr(id: string, _: FormState): Promise<FormState> {
  const res = await send("/v1/short-links", "POST", { target_type: "artwork", target_id: id, channel: "wall", placement: "label" });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/inventory/${id}`);
  return { saved: "QR code ready." };
}

// --- images: the browser uploads to Cloudinary itself, between these two calls -------------------------

export async function presignImage(artworkId: string) {
  return send<{ url: string; fields: Record<string, string> }>(`/v1/artworks/${artworkId}/media/presign`, "POST");
}

export async function addImage(artworkId: string, upload: Record<string, unknown>) {
  const res = await send<{ id: string; duplicates: { id: string; title: string; inventory_no: string }[] }>(
    `/v1/artworks/${artworkId}/media`,
    "POST",
    upload,
  );
  revalidatePath(`/app/inventory/${artworkId}`);
  return res;
}

export async function saveImage(artworkId: string, mediaId: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send(`/v1/media/${mediaId}`, "PUT", { alt_text: field(form, "alt_text"), credit: field(form, "credit") });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/inventory/${artworkId}`);
  return { saved: "Saved." };
}

export async function imageAction(artworkId: string, mediaId: string, _: FormState, form: FormData): Promise<FormState> {
  const remove = form.get("do") === "remove";
  const res = await send(remove ? `/v1/media/${mediaId}` : `/v1/media/${mediaId}/primary`, remove ? "DELETE" : "POST");
  if (res.error) return { error: res.error };
  revalidatePath(`/app/inventory/${artworkId}`);
  return { saved: remove ? "Removed." : "Now the main image." };
}

// --- artists -----------------------------------------------------------------------------------------

const artistBody = (form: FormData) => ({ name: field(form, "name"), birth_year: field(form, "birth_year"), bio: field(form, "bio") });

export async function createArtist(_: FormState, form: FormData): Promise<FormState> {
  const res = await send<{ id: string }>("/v1/artists", "POST", artistBody(form));
  if (res.error) return { error: res.error };
  revalidatePath("/app/artists");
  return { saved: `Added ${field(form, "name")}.` };
}

export async function saveArtist(id: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send(`/v1/artists/${id}`, "PUT", artistBody(form));
  if (res.error) return { error: res.error };
  revalidatePath(`/app/artists/${id}`);
  return { saved: "Saved." };
}
