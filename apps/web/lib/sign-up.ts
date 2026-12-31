/** S-PUB-21, the last step of signing up. The API refuses any other version of the wording. */
export const SIGN_UP_NOTICE = "su-1.0";

/** Where to finish it, coming back to `next`. */
export const welcome = (next: string) => `/auth/welcome?next=${encodeURIComponent(next)}`;

/** What the API answers someone who has not finished it, or who is under 18. */
export const unfinished = (code: string | undefined) => code === "sign_up_unfinished" || code === "under_age";

export interface SignUpState {
  /** Null until they said. */
  adult: boolean | null;
  /** Works at a gallery already. */
  works: boolean;
}

export const signUp = (token: string, body?: { adult: boolean; feed_history: boolean }) =>
  fetch(`${process.env.API_URL}/v1/me/sign-up`, {
    method: body ? "POST" : "GET",
    cache: "no-store",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body && JSON.stringify({ ...body, notice_version: SIGN_UP_NOTICE }),
  });
