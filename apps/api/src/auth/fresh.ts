import { Problem } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";

const FRESH_SECONDS = 15 * 60;

/** §6.8: some steps need a one-time code typed in the last few minutes, not just an open session. */
export function requireFresh(actor: Actor): void {
  if (!actor.signedInAt || Date.now() / 1000 - actor.signedInAt > FRESH_SECONDS) {
    throw new Problem(403, "step_up_required", "Confirm it is you", "Sign in with a new code, then try again");
  }
}
