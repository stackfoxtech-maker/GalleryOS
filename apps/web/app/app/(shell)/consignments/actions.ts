"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "../../action-form";
import { field, scaled, send } from "../../send";

export async function createAgreement(_: FormState, form: FormData): Promise<FormState> {
  const artist = field(form, "artist_id");
  if (!artist && !field(form, "contact_id")) return { error: "Choose an artist." };
  const res = await send<{ id: string }>("/v1/consignments", "POST", artist ? { artist_id: artist } : { contact_id: field(form, "contact_id") });
  if (res.error) return { error: res.error };
  redirect(`/app/consignments/${res.data!.id}`);
}

function agreement(form: FormData): { body?: Record<string, unknown>; error?: string } {
  const works: unknown[] = [];
  for (let i = 0; form.has(`work-${i}-id`); i++) {
    if (form.get(`work-${i}-remove`) === "yes") continue;
    const name = field(form, `work-${i}-no`);
    const price = scaled(form, `work-${i}-price`, 100, `${name}: agreed price`);
    const share = scaled(form, `work-${i}-share`, 100, `${name}: share`);
    const error = [price, share].find((v) => typeof v === "string");
    if (error) return { error: error as string };
    works.push({ artwork_id: field(form, `work-${i}-id`), agreed_price_minor: price, artist_share_bps: share });
  }
  const clauses: unknown[] = [];
  for (let i = 0; form.has(`clause-${i}-title`); i++) {
    const clause = { title: field(form, `clause-${i}-title`), text: field(form, `clause-${i}-text`) };
    if (clause.title || clause.text) clauses.push(clause);
  }
  const share = scaled(form, "share", 100, "The owner's share");
  if (typeof share === "string") return { error: share };
  return {
    body: {
      party_name: field(form, "party_name"),
      party_email: field(form, "party_email"),
      party_address: field(form, "party_address"),
      starts_on: field(form, "starts_on"),
      ends_on: field(form, "ends_on"),
      artist_share_bps: share,
      terms: { discount: field(form, "discount"), return_days: field(form, "return_days"), pay_days: field(form, "pay_days"), clauses },
      works: [...works, ...form.getAll("other").map((id) => ({ artwork_id: String(id) }))],
      add: field(form, "add"),
    },
  };
}

/** Saves the draft; with the second button also sends it, so what is sent is always what is on the screen. */
export async function saveAgreement(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { body, error } = agreement(form);
  if (error) return { error };
  const res = await send(`/v1/consignments/${id}`, "PUT", body);
  if (res.error) return { error: res.error };
  if (form.get("do") !== "send") {
    revalidatePath("/app/consignments", "layout");
    return { saved: "Saved." };
  }
  if (field(form, "add") || form.has("other")) {
    revalidatePath("/app/consignments", "layout");
    return { saved: "Saved, not sent: check the price and share of the works you just added, then send." };
  }
  return change(id, "send", undefined, "Sent.");
}

async function change(id: string, path: string, body: unknown, saved: string): Promise<FormState> {
  const res = await send(`/v1/consignments/${id}/${path}`, "POST", body);
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved };
}

export async function signedOnPaper(id: string, _: FormState, form: FormData) {
  return change(id, "signed-on-paper", { name: field(form, "name"), day: field(form, "day") }, "Recorded.");
}

export async function takeBack(id: string, _: FormState) {
  return change(id, "take-back", undefined, "It is a draft again.");
}

export async function endAgreement(id: string, _: FormState, form: FormData) {
  return change(id, "end", { reason: field(form, "reason") }, "Ended.");
}

export async function discardAgreement(id: string, _: FormState): Promise<FormState> {
  const res = await change(id, "discard", undefined, "Deleted.");
  if (res.error) return res;
  redirect("/app/consignments?tab=waiting");
}

export async function followUp(id: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send<{ id: string }>(`/v1/consignments/${id}/${form.get("do") === "renewal" ? "renewal" : "addendum"}`, "POST");
  if (res.error) return { error: res.error };
  redirect(`/app/consignments/${res.data!.id}`);
}
