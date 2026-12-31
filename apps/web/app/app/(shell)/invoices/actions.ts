"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "../../action-form";
import { getContext } from "../../../../lib/console";
import { field, scaled, send } from "../../send";

export async function createInvoice(contactId: string, artworkId: string | null, copy: string | null, _: FormState, form: FormData): Promise<FormState> {
  const { gallery } = await getContext();
  const res = await send<{ id: string }>("/v1/invoices", "POST", { kind: field(form, "kind"), contact_id: contactId, artwork_id: artworkId, copy, location_id: gallery?.place });
  if (res.error) return { error: res.error };
  redirect(`/app/invoices/${res.data!.id}`);
}

/** The lines are fields named line-0-…, line-1-…; the last is a blank one for adding, skipped when left blank. */
function lines(form: FormData): { lines?: unknown[]; error?: string } {
  const found: unknown[] = [];
  for (let i = 0; form.has(`line-${i}-description`); i++) {
    const at = (name: string) => `line-${i}-${name}`;
    if (form.get(at("remove")) === "yes") continue;
    const id = field(form, at("id"));
    if (!id && !field(form, at("description")) && !field(form, at("unit"))) continue;
    const unit = scaled(form, at("unit"), 100, `Line ${i + 1}: price`);
    const discount = scaled(form, at("discount"), 100, `Line ${i + 1}: discount`);
    const margin = form.get(at("margin")) === "yes";
    const paid = margin ? scaled(form, at("purchase"), 100, `Line ${i + 1}: purchase price`) : null;
    if (margin && paid === null) return { error: `Line ${i + 1}: what did the gallery pay for the work? The margin scheme needs it` };
    const error = [unit, discount, paid].find((v) => typeof v === "string");
    if (error) return { error: error as string };
    if (unit === null) return { error: `Line ${i + 1} needs a price` };
    found.push({ id: id || null, description: field(form, at("description")), hsn: field(form, at("hsn")), qty: field(form, at("qty")) || 1, unit_minor: unit, discount_minor: discount ?? 0, ...(form.has(at("may_margin")) && { purchase_minor: paid }) });
  }
  return { lines: found };
}

const INSTALMENTS = 4;
/** The payment schedule: rows left blank are skipped. */
function schedule(form: FormData): { schedule?: unknown[]; error?: string } {
  const found: unknown[] = [];
  for (let i = 0; i < INSTALMENTS; i++) {
    const label = field(form, `pay-${i}-label`);
    const amount = scaled(form, `pay-${i}-amount`, 100, `Payment ${i + 1}: amount`);
    if (typeof amount === "string") return { error: amount };
    if (!label && !amount) continue;
    found.push({ label: label || `Payment ${i + 1}`, due_on: field(form, `pay-${i}-due`), amount_minor: amount });
  }
  return { schedule: found };
}

async function change(id: string, path: string, method: string, body: unknown, saved: string): Promise<FormState> {
  const res = await send(`/v1/invoices/${id}${path}`, method, body);
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  return { saved };
}

export async function saveInvoice(id: string, _: FormState, form: FormData): Promise<FormState> {
  const parsed = lines(form);
  if (parsed.error) return { error: parsed.error };
  const plan = schedule(form);
  if (plan.error) return { error: plan.error };
  const place = field(form, "place_of_supply");
  return change(
    id,
    "",
    "PUT",
    {
      version: field(form, "version"),
      location_id: field(form, "location_id"),
      supply_type: place === "export" ? "export" : "domestic",
      place_of_supply: place === "export" ? null : place,
      buyer_name: field(form, "buyer_name"),
      buyer_address: field(form, "buyer_address"),
      buyer_gstin: field(form, "buyer_gstin"),
      due_on: field(form, "due_on"),
      terms: field(form, "terms"),
      schedule: plan.schedule,
      lines: parsed.lines,
    },
    "Saved.",
  );
}

export async function addWork(id: string, _: FormState, form: FormData) {
  return change(id, "/works", "POST", { inventory_no: field(form, "inventory_no"), copy: field(form, "copy") }, "Added.");
}

export async function saveBuyerTaxId(id: string, _: FormState, form: FormData) {
  const pan = field(form, "pan");
  return change(id, "/buyer-tax-id", "PUT", pan ? { pan } : { declaration: form.get("declaration") === "yes" }, "Saved.");
}

export async function issueInvoice(id: string, total: number, _: FormState) {
  return change(id, "/issue", "POST", { total_minor: total }, "Issued.");
}

export async function emailInvoice(id: string, kind: "copy" | "reminder", _: FormState) {
  return change(id, "/send", "POST", { kind }, kind === "copy" ? "Sent." : "Reminder sent.");
}

export async function setReminders(id: string, on: boolean, _: FormState) {
  return change(id, "/reminders", "PUT", { on }, on ? "Reminders are on." : "Reminders are off.");
}

export async function deleteDraft(id: string, _: FormState): Promise<FormState> {
  const res = await send(`/v1/invoices/${id}`, "DELETE");
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  redirect("/app/invoices");
}

export async function duplicateInvoice(id: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send<{ id: string }>(`/v1/invoices/${id}/duplicate`, "POST", { kind: field(form, "kind") });
  if (res.error) return { error: res.error };
  redirect(`/app/invoices/${res.data!.id}`);
}

export async function creditInvoice(id: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await send<{ id: string }>(`/v1/invoices/${id}/credit-note`, "POST", { reason: field(form, "reason") });
  if (res.error) return { error: res.error };
  revalidatePath("/app", "layout");
  redirect(`/app/invoices/${res.data!.id}`);
}
