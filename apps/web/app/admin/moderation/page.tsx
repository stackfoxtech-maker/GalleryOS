import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, left, when } from "../../../lib/admin";
import { OUTCOMES } from "../../../lib/moderation";

export const metadata: Metadata = { title: "Moderation · Admin" };

interface Case {
  id: string;
  type: string;
  title: string;
  text: string | null;
  reason: string;
  source: "report" | "screen" | "grievance";
  legal: boolean;
  due_at: string;
  outcome: string | null;
  review: string | null;
  decided_at: string | null;
  reports: number;
  before: number;
}
const QUEUES = { open: "To decide", appealed: "Appeals", decided: "Decided" } as const;

/** S-ADM-04: legal clocks first, then whatever is due soonest. */
export default async function ModerationPage({ searchParams }: { searchParams: Promise<{ queue?: string }> }) {
  const asked = (await searchParams).queue;
  const queue = asked && Object.hasOwn(QUEUES, asked) ? (asked as keyof typeof QUEUES) : "open";
  const cases = await adminApi<Case[]>(`/moderation?queue=${queue}`);
  return (
    <>
      <h1>Moderation</h1>
      <nav className="filters" aria-label="Queues">
        {Object.entries(QUEUES).map(([value, label]) => (
          <Link key={value} href={`/admin/moderation?queue=${value}`} aria-current={value === queue ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      {cases.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">Content</th>
              <th scope="col">Reason</th>
              <th scope="col">{queue === "decided" ? "Decision" : "Time left"}</th>
              <th scope="col">History</th>
            </tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/admin/moderation/${c.id}`}>{c.title}</Link>
                  {c.text && <p className="hint">{c.text}</p>}
                </td>
                <td>
                  {c.reason}
                  {c.legal && <strong> · Legal deadline</strong>}
                </td>
                {queue === "decided" ? (
                  <td>
                    {OUTCOMES[c.outcome!]}
                    {c.review && (c.review === "restored" ? ", then put back" : ", kept after an appeal")} <span className="hint">{when(c.decided_at!)}</span>
                  </td>
                ) : (
                  <td data-label="Time left: ">
                    <span className={Date.parse(c.due_at) < Date.now() ? "error" : undefined}>{left(c.due_at)}</span>
                  </td>
                )}
                <td>{[c.reports && `${c.reports} ${c.reports === 1 ? "report" : "reports"}`, c.before && `${c.before} earlier ${c.before === 1 ? "decision" : "decisions"} against them`].filter(Boolean).join(", ") || (c.source === "grievance" ? "Complaint" : "Automatic check")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>{queue === "decided" ? "Nothing has been decided yet." : "Nothing is waiting."}</p>
      )}
    </>
  );
}
