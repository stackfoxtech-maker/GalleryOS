import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, when } from "../../../../lib/admin";
import { MINUTES, seen, stateOf, type Grant, type Logged } from "../../../../lib/support";
import { ActionForm } from "../../../app/action-form";
import { SupportLog } from "../../../support-log";
import { confirmEmergency, endAccess, openGallery } from "../actions";

export const metadata: Metadata = { title: "Support access · Admin" };

interface Detail extends Grant {
  tenant_id: string;
  gallery: string;
  mine: boolean;
  may_end: boolean;
  authorised_by: string | null;
  ended_by: string | null;
  log: Logged[];
}

export default async function SupportGrantPage({ params }: { params: Promise<{ id: string }> }) {
  const g = await adminApi<Detail>(`/support-grants/${encodeURIComponent((await params).id)}`);
  const live = g.state === "granted" || g.state === "active";
  return (
    <>
      <p className="hint">
        <Link href="/admin/support">Support access</Link>
      </p>
      <h1>{g.gallery}</h1>
      <section className="card stack" aria-labelledby="access">
        <h2 id="access">{stateOf(g)}</h2>
        <dl className="facts">
          <dt>Ticket</dt>
          <dd>{g.ticket}</dd>
          <dt>Who</dt>
          <dd>{g.mine ? "You" : g.agent}</dd>
          <dt>What</dt>
          <dd>{seen(g.scopes)}</dd>
          <dt>How long</dt>
          <dd>{MINUTES[g.minutes]}</dd>
          <dt>Reason</dt>
          <dd className="lines">{g.reason}</dd>
          <dt>Asked</dt>
          <dd>{when(g.requested_at)}</dd>
          {g.starts_at && (
            <>
              <dt>{g.emergency ? "Confirmed" : "Allowed"}</dt>
              <dd>
                {when(g.starts_at)}, {g.authorised_by}
              </dd>
              <dt>{live ? "Ends" : "Ended"}</dt>
              <dd>
                {when(g.revoked_at ?? g.ends_at!)}
                {g.ended_by ? `, ${g.ended_by}` : !live && ", by itself"}
              </dd>
            </>
          )}
        </dl>
        {live && g.mine && (
          <ActionForm action={openGallery.bind(null, g.id)}>
            <button type="submit">Open the gallery</button>
          </ActionForm>
        )}
        {g.state === "requested" && g.emergency && !g.mine && (
          <>
            <p>An emergency is for a security incident only. When you confirm it, {g.agent} can look at this gallery without its approval, and its owners get an email.</p>
            <ActionForm action={confirmEmergency.bind(null, g.id)}>
              <button type="submit">Confirm the emergency</button>
            </ActionForm>
          </>
        )}
        {g.may_end && (live || g.state === "requested") && (
          <ActionForm action={endAccess.bind(null, g.id)}>
            <button type="submit" className="button-quiet">
              {live ? "End the access" : "Withdraw the request"}
            </button>
          </ActionForm>
        )}
      </section>
      <section aria-labelledby="log">
        <h2 id="log">Session log</h2>
        <SupportLog log={g.log} total={g.requests} />
      </section>
    </>
  );
}
