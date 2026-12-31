import Link from "next/link";
import type { Target } from "../../lib/moderation";

export function ReportLink({ type, target }: { type: Target; target: string }) {
  return (
    <Link href={`/report/${type}/${target}`} rel="nofollow" className="hint">
      Report<span className="visually-hidden"> this {type}</span>
    </Link>
  );
}
