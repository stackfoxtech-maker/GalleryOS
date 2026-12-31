"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { listDrafts, titleOf } from "../../../lib/drafts";
import { sendDraft, type Note } from "./inventory/send-draft";

interface Sent {
  id: string;
  title: string;
  refused?: string;
  notes: Note[];
}

/** S-INV-03 the queue: works finished without a connection go to the gallery from whatever page is open once it is back. */
export function SendDrafts({ tenant, user }: { tenant: string; user: string }) {
  const [waiting, setWaiting] = useState(0);
  const [sent, setSent] = useState<Sent[]>([]);

  useEffect(() => {
    let gone = false;
    const queue = async () => {
      const found = (await listDrafts(tenant, user).catch(() => [])).filter((d) => d.queued).reverse();
      if (!gone) setWaiting(found.length);
      return found;
    };
    // One tab at a time.
    const send = () =>
      navigator.locks?.request("send-drafts", { ifAvailable: true }, async (lock) => {
        if (!lock) return;
        for (const draft of await queue()) {
          if (gone || !navigator.onLine) return;
          const outcome = await sendDraft(draft).catch(() => null); // a fault on our side: again later
          if (!outcome || "waiting" in outcome) return;
          setSent((s) => [...s, { id: draft.id, title: titleOf(draft), ...("refused" in outcome ? { refused: outcome.refused, notes: [] } : { notes: outcome.sent }) }]);
        }
      });
    void queue().then(() => send());
    const timer = setInterval(send, 60_000);
    window.addEventListener("online", send);
    window.addEventListener("drafts", queue);
    return () => {
      gone = true;
      clearInterval(timer);
      window.removeEventListener("online", send);
      window.removeEventListener("drafts", queue);
    };
  }, [tenant, user]);

  if (!waiting && !sent.length) return null;
  return (
    <div className="banner" role="status">
      {waiting > 0 && <p>{waiting === 1 ? "1 work waits" : `${waiting} works wait`} on this device to be sent.</p>}
      {sent.map((s) => (
        <p key={s.id}>
          {s.refused ? (
            <>
              {s.title} was not saved: {s.refused}. <Link href="/app/inventory/new">Open the draft</Link>
            </>
          ) : (
            <>
              <Link href={`/app/inventory/${s.id}`}>{s.title}</Link> was saved.{" "}
              {s.notes.map((n) => (
                <span key={n.text}>
                  {n.text} {n.href && <Link href={n.href}>Compare</Link>}{" "}
                </span>
              ))}
            </>
          )}
        </p>
      ))}
    </div>
  );
}
