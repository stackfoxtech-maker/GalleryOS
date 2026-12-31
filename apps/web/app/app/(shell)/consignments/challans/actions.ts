"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "../../../action-form";
import { field, scaled, send } from "../../../send";

export async function createChallan(direction: string, reason: string, consignmentId: string | null, _: FormState, form: FormData): Promise<FormState> {
  const lines: unknown[] = [];
  for (let i = 0; form.has(`line-${i}-id`); i++) {
    if (form.get(`line-${i}-on`) !== "yes") continue;
    const value = scaled(form, `line-${i}-value`, 100, `Work ${i + 1}: value`);
    if (typeof value === "string") return { error: value };
    lines.push({ artwork_id: field(form, `line-${i}-id`), copy: field(form, `line-${i}-copy`), value_minor: value, condition: field(form, `line-${i}-condition`) });
  }
  if (!lines.length) return { error: "Tick at least one work." };
  const plain = ["party_name", "party_address", "party_gstin", "location_id", "issued_on", "due_back_on", "their_reference", "e_way_bill", "transport", "note"];
  const res = await send<{ id: string }>("/v1/challans", "POST", { direction, reason, consignment_id: consignmentId, ...Object.fromEntries(plain.map((name) => [name, field(form, name)])), lines });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  redirect(`/app/consignments/challans/${res.data!.id}`);
}

async function change(id: string, path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const res = await send(`/v1/challans/${id}/${path}`, method, body);
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved };
}

export async function receiveWorks(id: string, _: FormState, form: FormData): Promise<FormState> {
  const items = form.getAll("back").map((edition) => ({ edition_id: String(edition), condition: field(form, `condition-${String(edition)}`) }));
  if (!items.length) return { error: "Tick the works that came back." };
  return change(id, "receive", "POST", { day: field(form, "day"), location_id: field(form, "location_id"), items }, "Recorded.");
}

export async function saveTransport(id: string, _: FormState, form: FormData) {
  return change(id, "transport", "PUT", { e_way_bill: field(form, "e_way_bill"), transport: field(form, "transport") }, "Saved.");
}

export async function cancelChallan(id: string, _: FormState, form: FormData) {
  return change(id, "cancel", "POST", { reason: field(form, "reason") }, "Cancelled.");
}
