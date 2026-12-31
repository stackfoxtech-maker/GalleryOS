import { Problem } from "../common/problem.js";
import type { Tx } from "./db.service.js";

/** One of several: a refusal undoes only this one and comes back as words. Missing access, and faults, stop everything. */
export async function attempt(tx: Tx, work: () => Promise<unknown>): Promise<string | null> {
  await tx.query("SAVEPOINT attempt");
  try {
    await work();
    await tx.query("RELEASE SAVEPOINT attempt");
    return null;
  } catch (e) {
    if (!(e instanceof Problem) || e.getStatus() === 403) throw e;
    await tx.query("ROLLBACK TO SAVEPOINT attempt");
    const { title, detail } = e.getResponse() as { title: string; detail?: string };
    return [title, detail].filter(Boolean).join(". ");
  }
}
