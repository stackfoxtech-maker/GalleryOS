"use server";

import { revalidatePath } from "next/cache";
import { adminSend } from "../../../lib/admin";
import type { FormState } from "../../app/action-form";
import { field, scaled } from "../../app/send";

async function system(path: string, body: unknown, saved: string): Promise<FormState> {
  const res = await adminSend(`/system${path}`, body);
  if (res.error) return { error: res.error };
  revalidatePath("/admin", "layout");
  return { saved };
}

export async function setFlag(flag: string, tenant: string | null, _: FormState, form: FormData): Promise<FormState> {
  return system("/flags", { flag, tenant_id: tenant, value: field(form, "value"), note: field(form, "note") }, "Set. It counts from the next request on.");
}

export async function propose(kind: "legal_limit" | "tax_rate" | "art_treasure", _: FormState, form: FormData): Promise<FormState> {
  const value = kind === "art_treasure" ? Number(field(form, "value")) : scaled(form, "value", 100, kind === "tax_rate" ? "Rate" : "Amount");
  if (typeof value === "string") return { error: value };
  return system("/reference", { kind, key: field(form, "key"), name: field(form, "name"), value, effective_from: field(form, "effective_from"), source: field(form, "source") }, "Proposed. Another admin has to approve it.");
}

export async function decideChange(id: string, approve: boolean, _: FormState): Promise<FormState> {
  return system(`/reference/${id}/${approve ? "approve" : "reject"}`, undefined, approve ? "Approved." : "Done. Nothing changes.");
}

export async function addStaff(_: FormState, form: FormData): Promise<FormState> {
  return system("/staff", { email: field(form, "email"), role: field(form, "role") }, "Added.");
}

export async function resetSecondFactor(_: FormState, form: FormData): Promise<FormState> {
  return system("/second-factor/reset", { email: field(form, "email"), reason: field(form, "reason") }, "Reset. They are signed out everywhere and got an email.");
}

export async function endStaff(user: string, role: string, _: FormState): Promise<FormState> {
  return system(`/staff/${user}/end`, { role }, "Ended.");
}
