"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getContext } from "../../../../lib/console";
import type { Draft } from "../../../../lib/drafts";
import type { FormState } from "../../action-form";
import { field, scaled, send, told } from "../../send";
import { bulkBody, type BulkQuery } from "./bulk/change";

function artworkBody(form: FormData): { body?: Record<string, unknown>; error?: string } {
  const mm = field(form, "size_unit") === "in" ? 25.4 : 10;
  const numbers = {
    height_mm: scaled(form, "height_cm", mm, "Height"),
    width_mm: scaled(form, "width_cm", mm, "Width"),
    depth_mm: scaled(form, "depth_cm", mm, "Depth"),
    framed_height_mm: scaled(form, "framed_height_cm", mm, "Framed height"),
    framed_width_mm: scaled(form, "framed_width_cm", mm, "Framed width"),
    framed_depth_mm: scaled(form, "framed_depth_cm", mm, "Framed depth"),
    retail_price_minor: scaled(form, "price", 100, "Price"),
    cost_price_minor: scaled(form, "cost", 100, "Cost"),
  };
  const error = Object.values(numbers).find((v) => typeof v === "string");
  if (error) return { error: error as string };
  const body: Record<string, unknown> = { ...numbers };
  for (const name of ["artist_id", "inventory_no", "title", "year_made", "medium", "about", "category", "style", "subject", "edition_size", "status", "ownership", "price_visibility", "ai_declaration", "is_resale", "export_restriction", "provenance", "exhibition_history", "history_public"]) {
    if (form.has(name)) body[name] = field(form, name); // the API keeps or defaults what is left out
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

/** The same for a draft from this device: it chose the id, and gets back which pictures an earlier try already sent. */
export async function sendWork({ id, tenant, user, fields }: Pick<Draft, "id" | "tenant" | "user" | "fields">): Promise<{ data?: { existed: boolean; hashes: string[] }; error?: string; elsewhere?: true }> {
  // Another tab may have opened another gallery, or signed someone else in, since the page with the draft was made.
  const now = await getContext();
  if (now.gallery?.id !== tenant || now.user.id !== user) return { elsewhere: true };
  const form = new FormData();
  for (const [name, value] of fields) form.append(name, value);
  const { body, error } = artworkBody(form);
  if (error) return { error };
  const res = await send<{ existed: boolean }>("/v1/artworks", "POST", { ...body, id });
  if (res.error || !res.data?.existed) return { error: res.error, data: { existed: false, hashes: [] } };
  const work = await send<{ images: { sha256: string }[] }>(`/v1/artworks/${id}`, "GET");
  return { error: work.error, data: { existed: true, hashes: work.data?.images.map((i) => i.sha256) ?? [] } };
}

/** From the artist field: someone who is not in the list yet. */
export async function addArtist(name: string) {
  const res = await send<{ id: string }>("/v1/artists", "POST", { name });
  if (!res.error) revalidatePath("/app/artists");
  return res;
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

export async function applyBulk(query: BulkQuery, _: FormState): Promise<FormState> {
  const { body, error } = bulkBody(query);
  if (error) return { error };
  const res = await send<{ results: { error: string | null }[] }>("/v1/artworks/bulk", "POST", body);
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  const failed = res.data!.results.filter((r) => r.error);
  if (failed.length) return { error: `${failed.length} could not be changed: ${failed[0]!.error}` };
  redirect("/app/inventory");
}

interface Several {
  results: { title: string; error: string | null }[];
}

export async function moveSeveral(ids: string[], _: FormState, form: FormData): Promise<FormState> {
  const res = await send<Several & { place: string }>("/v1/artworks/move", "POST", { ids, ...Object.fromEntries(["to_location_id", "reason", "day", "note"].map((name) => [name, field(form, name)])) });
  if (res.error) return { error: res.error };
  revalidatePath("/app/inventory", "layout");
  return told(res.data!.results, "work", `moved to ${res.data!.place}`);
}

export async function addToShow(ids: string[], _: FormState, form: FormData): Promise<FormState> {
  const show = field(form, "show");
  const res = await send<Several>(`/v1/exhibitions/${encodeURIComponent(show)}/works/several`, "POST", { ids });
  if (res.error) return { error: res.error };
  revalidatePath("/app/shows", "layout");
  if (res.data!.results.every((r) => !r.error)) redirect(`/app/shows/${encodeURIComponent(show)}`);
  return told(res.data!.results, "work", "added");
}

export async function saveView(page: "inventory" | "contacts", query: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send("/v1/saved-views", "POST", { page, name: field(form, "name"), query });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/${page}`);
  return { saved: "Saved. It is at the top of the page." };
}

export async function removeView(page: "inventory" | "contacts", id: string, _: FormState): Promise<FormState> {
  const res = await send(`/v1/saved-views/${id}`, "DELETE");
  if (res.error) return { error: res.error };
  revalidatePath(`/app/${page}`);
  return { saved: "Removed." };
}

export async function setArchived(id: string, archive: boolean, _: FormState): Promise<FormState> {
  const res = await send(`/v1/artworks/${id}/${archive ? "archive" : "restore"}`, "POST");
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved: archive ? "Archived." : "Restored as a draft." };
}

async function edition(id: string, path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const res = await send(`/v1/artworks/${id}/editions${path}`, method, body);
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved };
}

export async function addProofs(id: string, _: FormState, form: FormData) {
  return edition(id, "", "POST", { kind: field(form, "kind"), count: field(form, "count") }, "Added.");
}

export async function saveCopyPrice(id: string, copy: string, _: FormState, form: FormData): Promise<FormState> {
  const price = scaled(form, "price", 100, "Price");
  if (typeof price === "string") return { error: price };
  return edition(id, `/${copy}/price`, "PUT", { price_minor: price }, "Saved.");
}

export async function retireCopy(id: string, copy: string, retire: boolean, _: FormState, form: FormData): Promise<FormState> {
  if (retire && !field(form, "reason")) return { error: "Say why" };
  return edition(id, `/${copy}/retired`, "PUT", { reason: retire ? field(form, "reason") : null }, retire ? "Retired." : "Brought back.");
}

export async function makeQr(id: string, _: FormState): Promise<FormState> {
  const res = await send("/v1/short-links", "POST", { target_type: "artwork", target_id: id, channel: "wall", placement: "label" });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/inventory/${id}`);
  return { saved: "QR code ready." };
}

// --- images: the browser uploads to Cloudinary itself, between these two calls -------------------------

/** What has pictures: its name in the API, and where its console page is. */
const PAGES = { artworks: "inventory", exhibitions: "shows", posts: "posts", artists: "artists" } as const;
export type Pictured = keyof typeof PAGES;

export async function presignImage(kind: Pictured, id: string) {
  return send<{ url: string; fields: Record<string, string> }>(`/v1/${kind}/${id}/media/presign`, "POST");
}

export async function addImage(kind: Pictured, id: string, upload: Record<string, unknown>) {
  const res = await send<{ id: string; duplicates: { id: string; title: string; inventory_no: string }[] }>(`/v1/${kind}/${id}/media`, "POST", upload);
  revalidatePath(`/app/${PAGES[kind]}/${id}`);
  return res;
}

export async function saveImage(kind: Pictured, id: string, mediaId: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send<{ visibility: string }>(`/v1/media/${mediaId}`, "PUT", {
    alt_text: field(form, "alt_text"),
    credit: field(form, "credit"),
    ...(kind === "artworks" && { role: field(form, "role"), visibility: field(form, "visibility"), rights_status: field(form, "rights_status"), rights_expires_on: field(form, "rights_expires_on") }),
  });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/${PAGES[kind]}/${id}`);
  if (field(form, "visibility") === "public" && res.data?.visibility === "private") return { saved: "Saved, for your team only: pictures of the condition start private. Choose Everyone and save again to show it." };
  return { saved: "Saved." };
}

export async function replaceImage(kind: Pictured, id: string, mediaId: string, upload: Record<string, unknown>) {
  const res = await send(`/v1/media/${mediaId}/file`, "PUT", upload);
  revalidatePath(`/app/${PAGES[kind]}/${id}`);
  return res;
}

export async function imageAction(kind: Pictured, id: string, mediaId: string, _: FormState, form: FormData): Promise<FormState> {
  const what = field(form, "do");
  const remove = what === "remove";
  const res = remove ? await send(`/v1/media/${mediaId}`, "DELETE") : await send(`/v1/media/${mediaId}/move`, "POST", { to: what });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/${PAGES[kind]}/${id}`);
  return { saved: remove ? "Removed." : "Moved." };
}

async function moved(artworkId: string, path: string, form: FormData, extra: Record<string, string>, saved: string): Promise<FormState> {
  const res = await send(`/v1/artworks/${artworkId}/movements${path}`, "POST", { copy: field(form, "copy") || "1", day: field(form, "day"), note: field(form, "note"), ...extra });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/inventory/${artworkId}`, "layout");
  return { saved };
}

export async function recordMove(artworkId: string, _: FormState, form: FormData) {
  return moved(artworkId, "", form, { to_location_id: field(form, "to_location_id"), reason: field(form, "reason") }, "Recorded.");
}

export async function recordDelivery(artworkId: string, _: FormState, form: FormData) {
  return moved(artworkId, "/delivery", form, { name: field(form, "name") }, "Recorded.");
}

// --- artists -----------------------------------------------------------------------------------------

const ARTIST_FIELDS = ["name", "also_known", "birth_year", "death_year", "city", "bio", "website", "instagram", "representation", "notes"];

function artistBody(form: FormData): { body?: Record<string, unknown>; error?: string } {
  const share = form.has("share") ? scaled(form, "share", 100, "The usual share") : undefined;
  if (typeof share === "string") return { error: share };
  return { body: { ...Object.fromEntries(ARTIST_FIELDS.map((name) => [name, field(form, name)])), art_treasure: field(form, "art_treasure") === "yes", artist_share_bps: share } };
}

/** Then back to the record, which shows who it is. */
export async function setArtistContact(id: string, contactId: string | null, _: FormState, form: FormData): Promise<FormState> {
  const res = await send(`/v1/artists/${id}/contact`, "PUT", { contact_id: contactId, estate: field(form, "estate") === "yes" });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/artists/${id}`);
  redirect(`/app/artists/${id}`);
}

export async function addArtistEntry(id: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send(`/v1/artists/${id}/entries`, "POST", Object.fromEntries(["kind", "title", "place", "year", "url"].map((name) => [name, field(form, name)])));
  if (res.error) return { error: res.error };
  revalidatePath(`/app/artists/${id}`);
  return { saved: "Added." };
}

export async function removeArtistEntry(id: string, entryId: string, _: FormState): Promise<FormState> {
  const res = await send(`/v1/artists/${id}/entries/${entryId}`, "DELETE");
  if (res.error) return { error: res.error };
  revalidatePath(`/app/artists/${id}`);
  return { saved: "Removed." };
}

/** S-ART-01: the other entry of the same artist goes into the one that was chosen. */
export async function mergeArtists(ids: [string, string], _: FormState, form: FormData): Promise<FormState> {
  const keep = field(form, "keep");
  const other = ids.find((id) => id !== keep);
  if (!keep || !ids.includes(keep)) return { error: "Choose which one to keep." };
  const res = await send(`/v1/artists/${keep}/merge`, "POST", { other_id: other });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  redirect(`/app/artists/${keep}`);
}

/** §11.5: this artist is the one on that public page, or gets a page of their own again. */
export async function joinArtist(id: string, _: FormState, form: FormData): Promise<FormState> {
  const identity = field(form, "identity_id");
  const res = await send(`/v1/artists/${id}/identity`, "PUT", { identity_id: identity || null });
  if (res.error) return { error: res.error };
  revalidatePath(`/app/artists/${id}`);
  return { saved: identity ? "Joined. Your works now appear on that page." : "This artist has a page of their own again." };
}

export async function createArtist(_: FormState, form: FormData): Promise<FormState> {
  const { body, error } = artistBody(form);
  if (error) return { error };
  const res = await send<{ id: string }>("/v1/artists", "POST", body);
  if (res.error) return { error: res.error };
  revalidatePath("/app/artists");
  return { saved: `Added ${field(form, "name")}.` };
}

export async function saveArtist(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { body, error } = artistBody(form);
  if (error) return { error };
  const res = await send(`/v1/artists/${id}`, "PUT", body);
  if (res.error) return { error: res.error };
  revalidatePath(`/app/artists/${id}`);
  return { saved: "Saved." };
}
