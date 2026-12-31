"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminSend } from "../../lib/admin";
import type { FormState } from "../app/action-form";
import { field } from "../app/send";

export async function setSuspended(id: string, suspend: boolean, _: FormState, form: FormData): Promise<FormState> {
  const res = await adminSend(`/tenants/${id}/${suspend ? "suspend" : "restore"}`, { reason: field(form, "reason") });
  if (res.error) return { error: res.error };
  revalidatePath("/admin", "layout");
  return { saved: suspend ? "Suspended. The owners will get an email." : "Restored. The owners will get an email." };
}

/** The buttons of the review form carry the outcome. */
export async function decide(path: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await adminSend(`${path}/decision`, { outcome: field(form, "outcome"), checks: form.getAll("checks").map(String), note: field(form, "note"), version: field(form, "version") });
  if (res.error) return { error: res.error };
  revalidatePath("/admin", "layout");
  redirect(path.startsWith("/claims") ? "/admin/claims" : "/admin/verification");
}

const listing = (form: FormData) => Object.fromEntries(["name", "city", "address", "website"].map((n) => [n, field(form, n)]));

async function claims(path: string, body: unknown, saved: string): Promise<FormState> {
  const res = await adminSend(`/claims${path}`, body);
  if (res.error) return { error: res.error };
  revalidatePath("/admin", "layout");
  return { saved };
}

export async function createListing(_: FormState, form: FormData): Promise<FormState> {
  return claims("/listings", listing(form), "Added. It is in the directory now, marked as unclaimed.");
}

export async function addNote(id: string, _: FormState, form: FormData): Promise<FormState> {
  return claims(`/listings/${id}/notes`, { body: field(form, "body") }, "Added.");
}

export async function removeListing(id: string, _: FormState, form: FormData): Promise<FormState> {
  return claims(`/listings/${id}/remove`, { reason: field(form, "reason") }, "Removed.");
}

export async function splitClaim(id: string, _: FormState, form: FormData): Promise<FormState> {
  return claims(`/${id}/decision`, { outcome: "split", ...listing(form) }, "The claim now has its own listing. Decide it there.");
}

export async function reverseClaim(id: string, _: FormState, form: FormData): Promise<FormState> {
  return claims(`/${id}/reverse`, { note: field(form, "note") }, "Reversed. The gallery will get an email.");
}

export async function decideCase(id: string, _: FormState, form: FormData): Promise<FormState> {
  const res = await adminSend(`/moderation/${id}/decision`, { outcome: field(form, "outcome"), label: field(form, "label"), note: field(form, "note"), notify: form.get("silent") !== "on" });
  if (res.error) return { error: res.error };
  revalidatePath("/admin", "layout");
  redirect("/admin/moderation");
}

export async function reviewCase(id: string, outcome: "upheld" | "restored", _: FormState, form: FormData): Promise<FormState> {
  const res = await adminSend(`/moderation/${id}/review`, { outcome, note: field(form, "note") });
  if (res.error) return { error: res.error };
  revalidatePath("/admin", "layout");
  return { saved: "Done. The owner will get an email." };
}

async function grievance(path: string, body: unknown, saved: string): Promise<FormState> {
  const res = await adminSend(`/grievances${path}`, body);
  if (res.error) return { error: res.error };
  revalidatePath("/admin", "layout");
  return { saved };
}

export async function enterGrievance(_: FormState, form: FormData): Promise<FormState> {
  return grievance("", Object.fromEntries(["kind", "source", "url", "body", "name", "email", "phone"].map((n) => [n, field(form, n)])), "Added. If there is an email address, we sent the ticket number.");
}

export async function acknowledgeGrievance(id: string, _: FormState): Promise<FormState> {
  return grievance(`/${id}/acknowledge`, undefined, "It shows as in review now.");
}

export async function resolveGrievance(id: string, _: FormState, form: FormData): Promise<FormState> {
  if (/\[[^\]]+\]/.test(field(form, "answer"))) return { error: "Fill in or remove what is in square brackets" };
  return grievance(`/${id}/resolve`, { outcome: field(form, "outcome"), answer: field(form, "answer") }, "Answered.");
}

export async function reviewGrievance(id: string, review: "upheld" | "changed", _: FormState, form: FormData): Promise<FormState> {
  return grievance(`/${id}/review`, { review, note: field(form, "note") }, "Answered.");
}

export async function holdGrievance(id: string, _: FormState, form: FormData): Promise<FormState> {
  return grievance(`/${id}/hold`, { reason: field(form, "reason") }, field(form, "reason") ? "On legal hold: it will not be deleted." : "The hold has ended.");
}

export async function takeRequest(id: string, _: FormState): Promise<FormState> {
  const res = await adminSend(`/verification/${id}/take`);
  if (res.error) return { error: res.error };
  revalidatePath("/admin", "layout");
  return { saved: "You are checking this one." };
}
