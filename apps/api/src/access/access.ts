import type { Tx } from "../db/db.service.js";
import { Problem } from "../common/problem.js";

/**
 * Refuses unless the acting user has an active, unexpired membership in the current gallery with a role that
 * allows `key` (bible §6.1), or is let in for support with a scope that shows it (§6.9). Run it inside the same transaction as the work it guards.
 * shortcut: approval mode and plan limits are not applied yet, so an "approval" grant does not pass.
 * Of the scopes only "own" is (ownOnly); "location" and "team" need records that carry one.
 */
export async function requirePermission(tx: Tx, key: string): Promise<void> {
  if (await hasPermission(tx, key)) return;
  if ((await tx.query("SELECT second_factor_due() AS due")).rows[0].due) throw SECOND_FACTOR;
  throw new Problem(403, "forbidden", "You do not have access to this", `Needs ${key}`);
}

/** §6.2 sign-in rule: some roles, and platform staff, need a second factor before they can do anything. */
export const SECOND_FACTOR = new Problem(403, "second_factor_required", "Set up a second step for signing in", "Your role needs one, so an emailed code alone does not open the gallery");

/**
 * The grants (`rp`) that let someone act: a plain "allow", or "draft" on a permission that is itself only about
 * drafting (sales.invoice.draft), where drafting is all it asks.
 */
export const GRANTED = "(rp.mode = 'allow' OR (rp.mode = 'draft' AND rp.permission_key LIKE '%.draft'))";

/** As requirePermission, for deciding what to show, e.g. prices only to people who may see them. */
export function hasPermission(tx: Tx, key: string): Promise<boolean> {
  return granted(tx, key, GRANTED);
}

/** True for someone who may prepare it for another person to publish (§6.5 "D"), and for that person. */
export function mayDraft(tx: Tx, key: string): Promise<boolean> {
  return granted(tx, key, "rp.mode IN ('allow','draft')");
}

async function granted(tx: Tx, key: string, modes: string): Promise<boolean> {
  const { rowCount } = await tx.query(`SELECT 1 FROM acting_grants rp WHERE rp.permission_key = $1 AND ${modes} LIMIT 1`, [key]);
  return Boolean(rowCount);
}

async function scopes(tx: Tx, key: string): Promise<string[]> {
  const { rows } = await tx.query<{ scope: string }>(`SELECT DISTINCT rp.scope FROM acting_grants rp WHERE rp.permission_key = $1 AND ${GRANTED}`, [key]);
  return rows.map((r) => r.scope);
}

/**
 * True when every grant of `key` is limited to the person's own records, e.g. an art advisor's contacts (§6.5).
 * Booth staff count as own too, until fairs exist. Someone who also has a wider role is not limited.
 */
export async function ownOnly(tx: Tx, key: string): Promise<boolean> {
  return (await scopes(tx, key)).every((s) => ["own", "booth", "self"].includes(s));
}

/** True when some grant of `key` covers the whole gallery or a location, not only a team's or one's own records: who sees an agreement's money (§6.6). */
export async function beyondTeam(tx: Tx, key: string): Promise<boolean> {
  return (await scopes(tx, key)).some((s) => s === "all" || s === "location");
}

/** True when some grant of `key` has no limit at all, e.g. a director approving any discount, but not a manager. */
export async function unlimited(tx: Tx, key: string): Promise<boolean> {
  return (await scopes(tx, key)).includes("all");
}
