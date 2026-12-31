import Link from "next/link";
import { ReportLink } from "./(public)/report-link";
import { priceLine, type Work } from "./(public)/work-card";

export interface Message {
  id: string;
  from_gallery: boolean;
  body: string | null;
  at: string;
  limit: "held" | "removed" | null;
  /** Which member of the gallery wrote it; for the gallery only. */
  by?: string | null;
  works: { title: string; work: Work | null }[];
  files: { id: string; name: string; size: number }[];
}

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** A conversation from either side (MSG-001). `files` is where the reader's side opens an attachment. */
export function Conversation({ messages, gallerySide, names, seenAt, files }: { messages: Message[]; gallerySide: boolean; names: { gallery: string; person: string }; seenAt: string | null; files: string }) {
  const lastMine = messages.filter((m) => m.from_gallery === gallerySide).at(-1);
  return (
    <ol className="conversation">
      {messages.map((m) => {
        const mine = m.from_gallery === gallerySide;
        return (
          <li key={m.id} className={mine ? "mine" : undefined}>
            <p className="hint">
              <strong>{mine ? (gallerySide ? (m.by ?? names.gallery) : "You") : m.from_gallery ? names.gallery : names.person}</strong> · <time dateTime={m.at}>{when(m.at)}</time>
            </p>
            {m.works.map(({ title, work }) =>
              work ? (
                <p key={work.slug} className="message-work">
                  {work.image.thumb && <img src={work.image.thumb} alt="" loading="lazy" />}
                  <span>
                    <Link href={`/artwork/${work.slug}`} className="serif">
                      {work.title}
                    </Link>
                    <br />
                    <span className="hint">
                      {work.artist.name} · {priceLine(work)}
                    </span>
                  </span>
                </p>
              ) : (
                <p key={title} className="hint">
                  {title}, no longer listed
                </p>
              ),
            )}
            {m.body ? <p className="lines">{m.body}</p> : <p className="hint">This message was taken down.</p>}
            {m.files.map((f) => (
              <p key={f.id}>
                <a href={`${files}/${f.id}`} download>
                  {f.name}
                </a>{" "}
                <span className="hint">{Math.max(1, Math.round(f.size / 1024)).toLocaleString("en-IN")} KB</span>
              </p>
            ))}
            {m.limit === "held" && <p className="hint">Messages with links wait until we have looked at them.</p>}
            {mine && m === lastMine && seenAt && seenAt >= m.at && <p className="hint">Seen {when(seenAt)}</p>}
            {!mine && !m.limit && <ReportLink type="message" target={m.id} />}
          </li>
        );
      })}
    </ol>
  );
}

/** The fields of an answer, for both sides. */
export function MessageFields({ filesOn, text }: { filesOn: boolean; text?: string }) {
  return (
    <>
      <div className="field">
        <label htmlFor="message-body">Your message</label>
        <textarea id="message-body" name="body" rows={5} maxLength={5000} defaultValue={text} required />
      </div>
      {filesOn && (
        <div className="field">
          <label htmlFor="message-file">File (optional: PDF, JPEG or PNG, up to 3 MB)</label>
          <input id="message-file" name="file" type="file" accept="application/pdf,image/jpeg,image/png" aria-describedby="file-hint" />
          <span id="file-hint" className="hint">
            We check it for malware first. A photo from a phone can say where it was taken.
          </span>
        </div>
      )}
    </>
  );
}
