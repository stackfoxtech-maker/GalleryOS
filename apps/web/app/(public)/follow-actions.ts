"use server";

import { revalidatePath } from "next/cache";
import { asPerson } from "../../lib/visitor";

type Target = "gallery" | "artist" | "show";
const e = encodeURIComponent;

/** `from` is the page to come back to after signing in. */
export async function follow(type: Target, slug: string, from: string, how: "follow" | "mute" | "unfollow") {
  await asPerson(`/follows/${e(type)}/${e(slug)}`, from, how === "unfollow" ? "DELETE" : "PUT", how === "unfollow" ? undefined : { muted: how === "mute" });
  revalidatePath("/", "layout");
}

export async function save(slug: string, from: string, on: boolean) {
  await asPerson(`/me/saves/${e(slug)}`, from, on ? "PUT" : "DELETE");
  revalidatePath("/", "layout");
}

export async function block(slug: string, from: string, on: boolean) {
  await asPerson(`/blocks/${e(slug)}`, from, on ? "PUT" : "DELETE");
  revalidatePath("/", "layout");
}

export async function react(post: string, kind: "like" | "save" | "hide", from: string, on: boolean) {
  await asPerson(`/reactions/post/${e(post)}/${e(kind)}`, from, on ? "PUT" : "DELETE");
  revalidatePath("/", "layout");
}
