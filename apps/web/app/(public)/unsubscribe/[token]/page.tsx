import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { publicApi } from "../../../../lib/public";

export const metadata: Metadata = { title: "Stop these emails · Gallery OS", robots: { index: false }, referrer: "same-origin" };

const KINDS: Record<string, string> = { messages: "when a gallery writes to you", enquiries: "when someone writes to a gallery you work for", reminders: "with reminders for your work" };

/** MSG-009 one-tap unsubscribe, from the end of an email. A button, because mail scanners open every link. */
export default async function UnsubscribePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ done?: string }> }) {
  const [{ token }, { done }] = await Promise.all([params, searchParams]);
  const found = await publicApi<{ kind: string }>(`/unsubscribe/${encodeURIComponent(token)}`);
  if (!found) notFound();
  return (
    <main id="main" className="public" tabIndex={-1}>
      <h1>{done ? "You will not get these emails any more" : "Stop these emails?"}</h1>
      <p>{done ? `We no longer email you ${KINDS[found.kind]}.` : `We email you ${KINDS[found.kind]}.`}</p>
      {!done && (
        <form action={`/unsubscribe/${token}/now`} method="post">
          <button type="submit">Stop them</button>
        </form>
      )}
      <p>
        <Link href="/me/privacy">Choose which emails come, and when</Link>
      </p>
    </main>
  );
}
