import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../../../lib/console";
import { when } from "../../../../../../../lib/admin";
import { seen, STATES, type Grant, type Logged } from "../../../../../../../lib/support";
import { SupportLog } from "../../../../../../support-log";

export const metadata: Metadata = { title: "What support opened · Gallery OS" };

export default async function SupportLogPage({ params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("settings.access.manage")) redirect("/app/settings/security");
  const g = await api<Grant & { allowed_by: string | null; ended_by: string | null; ended_by_agent: boolean | null; log: Logged[] }>(`/v1/support-grants/${encodeURIComponent((await params).id)}`, { tenant: gallery.id }).catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  });
  return (
    <>
      <p className="hint">
        <Link href="/app/settings/security/support">Support access</Link>
      </p>
      <h1>What {g.agent} opened</h1>
      <p>
        {STATES[g.state]}. {seen(g.scopes)}. Ticket {g.ticket}.
      </p>
      {g.starts_at && (
        <p>
          {g.emergency ? "Opened for a security incident without asking you" : `Allowed by ${g.allowed_by}`}, {when(g.starts_at)}. {g.state === "ended" ? "Ended" : "Ends"} {when(g.revoked_at ?? g.ends_at!)}
          {g.ended_by && `, by ${g.ended_by}${g.ended_by_agent ? " from Gallery OS" : ""}`}.
        </p>
      )}
      <SupportLog log={g.log} total={g.requests} />
    </>
  );
}
