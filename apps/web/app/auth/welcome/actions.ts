"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_COOKIE, safeNext } from "../../../lib/auth";
import { signUp, welcome, type SignUpState } from "../../../lib/sign-up";
import type { FormState } from "../../app/action-form";

/** What to open for someone who came to no page in particular. shortcut: artists get the feed until they have pages of their own. */
const START: Record<string, string> = { collector: "/me/saves", artist: "/feed" };

export async function finish(to: string, _: FormState, form: FormData): Promise<FormState> {
  const next = safeNext(to);
  const age = form.get("age");
  if (age !== "adult" && age !== "minor") return { error: "Choose your age first." };
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  const res = token ? await signUp(token, { adult: age === "adult", feed_history: form.get("feed_history") === "yes" }) : null;
  if (!res || res.status === 401) redirect(`/auth?next=${encodeURIComponent(next)}`);
  if (!res.ok) return { error: res.status === 409 ? "The wording has changed. Load the page again and read it." : "We could not save this. Try again." };
  const { adult } = (await res.json()) as SignUpState;
  redirect(!adult ? welcome(next) : ((next === "/app" && START[String(form.get("as"))]) || next));
}
