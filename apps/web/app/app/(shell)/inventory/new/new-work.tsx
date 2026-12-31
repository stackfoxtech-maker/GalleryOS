"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { dropDraft, keepDraft, listDrafts, newId, titleOf, type Draft } from "../../../../../lib/drafts";
import { createArtwork } from "../actions";
import type { ArtistOption } from "../artist-picker";
import { ArtworkFields, type Artwork } from "../artwork-fields";
import { sendDraft, type Note } from "../send-draft";
import { Pictures } from "./pictures";

const time = (at: number) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(at);

/** What the API asks for before a work can be public (missingToPublish in artworks.service.ts), as the form stands now. */
function missing(form: HTMLFormElement, pictures: number): string[] {
  const data = new FormData(form);
  const has = (name: string) => Boolean(String(data.get(name) ?? "").trim());
  return [
    !pictures && "a picture",
    !has("artist_id") && "the artist",
    !has("title") && "the title",
    !(has("height_cm") && has("width_cm")) && "height and width",
    !has("medium") && "the medium",
    data.get("status") === "draft" && "availability",
    data.get("price_visibility") === "public" && !has("price") && "a price, or price on request",
  ].filter((m): m is string => Boolean(m));
}
const PARTS = 7;

/** Puts a draft's words back into fields that are already on the page. The artist field gets its own through props. */
function fill(form: HTMLFormElement, fields: [string, string][]) {
  for (const [name, value] of fields) {
    const el = form.elements.namedItem(name);
    if (name !== "artist_id" && name !== "artist_name" && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) el.value = value;
  }
}

interface Props {
  tenant: string;
  user: string;
  work?: Partial<Artwork>;
  artists: ArtistOption[];
  currency: string;
  canPrice: boolean;
  draftsOnly: boolean;
  canCost: boolean;
  canPublish: boolean;
}

/**
 * S-INV-03 add a work: pictures first, what is still needed to publish, and everything typed kept on this device
 * until the gallery has it. Without a connection it waits in line (send-drafts.tsx). Without scripts it is a plain form.
 * shortcut: the page itself has to be open already when the connection goes; opening it offline needs a service worker.
 */
export function NewWork({ tenant, user, work, artists, canPublish, ...fields }: Props) {
  const router = useRouter();
  const [state, dispatch] = useActionState(createArtwork, {});
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The draft on screen. A new one gets its id when something is typed. */
  const [draft, setDraft] = useState<Draft | null>(null);
  const [round, setRound] = useState(0);
  const id = useRef<string | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const latest = useRef(files);
  latest.current = files;
  const [needs, setNeeds] = useState<string[] | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [status, setStatus] = useState<{ error?: string; note?: string; busy?: boolean }>({});
  const [done, setDone] = useState<{ id: string; title: string; notes: Note[] } | null>(null);

  useEffect(() => {
    const load = () => void listDrafts(tenant, user).then(setDrafts, () => {}); // a private window may have no database
    load();
    window.addEventListener("drafts", load);
    return () => window.removeEventListener("drafts", load);
  }, [tenant, user]);

  // A new round: another draft, or an empty form.
  useEffect(() => {
    if (!form.current) return;
    if (draft) fill(form.current, draft.fields);
    setNeeds(missing(form.current, latest.current.length));
  }, [round, draft]);

  const now = (more: Partial<Draft> = {}): Draft => ({
    id: (id.current ??= newId()),
    tenant,
    user,
    fields: [...new FormData(form.current!)].filter((e): e is [string, string] => typeof e[1] === "string" && !e[0].startsWith("$")),
    files: latest.current,
    publish: false,
    queued: false,
    at: Date.now(),
    ...more,
  });

  function touched() {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!form.current) return;
      setNeeds(missing(form.current, latest.current.length));
      keepDraft(now()).then(
        () => setStatus({ note: "Kept on this device. The gallery gets it when you save." }),
        () => setStatus({ note: "This browser cannot keep a draft. Save before you close the page." }),
      );
    }, 400);
  }

  function begin(next: Draft | null) {
    clearTimeout(timer.current);
    id.current = next?.id ?? null;
    latest.current = next?.files ?? [];
    setFiles(latest.current);
    setDraft(next);
    setStatus({ error: next?.error });
    setDone(null);
    setRound((n) => n + 1);
    window.scrollTo(0, 0);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearTimeout(timer.current);
    const publish = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "publish";
    const mine = now({ publish });
    setStatus({ busy: true, note: "Saving…" });
    try {
      await keepDraft(mine).catch(() => {});
      const outcome = await sendDraft(mine);
      if ("refused" in outcome) return setStatus({ error: outcome.refused });
      if ("waiting" in outcome) {
        begin(null);
        return setStatus({ note: `${titleOf(mine)} waits on this device and is sent when the connection is back and this gallery is open. You can add the next work.` });
      }
      if (!outcome.sent.length) return router.push(`/app/inventory/${mine.id}`);
      begin(null);
      setDone({ id: mine.id, title: titleOf(mine), notes: outcome.sent });
    } catch {
      setStatus({ error: "Something went wrong. Your draft is kept on this device; try again." });
    }
  }

  const open = drafts.filter((d) => !d.queued && d.id !== id.current);
  if (done) {
    return (
      <section className="card stack" aria-labelledby="done">
        <h2 id="done">{done.title} is saved</h2>
        <ul>
          {done.notes.map((n) => (
            <li key={n.text}>
              {n.text} {n.href && <Link href={n.href}>Compare</Link>}
            </li>
          ))}
        </ul>
        <p className="row-actions">
          <Link href={`/app/inventory/${done.id}`} className="button">
            Open the work
          </Link>
          <button type="button" className="button-quiet" onClick={() => begin(null)}>
            Add another work
          </button>
        </p>
      </section>
    );
  }
  return (
    <>
      {open.length > 0 && (
        <section className="card" aria-labelledby="drafts">
          <h2 id="drafts">Not finished on this device</h2>
          <ul className="plain-list">
            {open.map((d) => (
              <li key={d.id} className="row-actions">
                <span>
                  {titleOf(d)}{" "}
                  <span className="hint">
                    {time(d.at)}
                    {d.files.length > 0 && `, ${d.files.length} ${d.files.length === 1 ? "picture" : "pictures"}`}
                  </span>
                  {d.error && <span className="error"> {d.error}</span>}
                </span>
                <button type="button" className="button-quiet" onClick={() => begin(d)}>
                  Continue<span className="visually-hidden"> {titleOf(d)}</span>
                </button>
                <button type="button" className="button-quiet" onClick={() => void dropDraft(d.id)}>
                  Throw away<span className="visually-hidden"> {titleOf(d)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="card">
        <form ref={form} action={dispatch} onSubmit={submit} onChange={touched} aria-busy={status.busy}>
          <fieldset key={round} disabled={status.busy} className="plain">
            <Pictures
              files={files}
              onChange={(next) => {
                latest.current = next;
                setFiles(next);
                touched();
              }}
            />
            <ArtworkFields
              {...fields}
              artists={artists}
              work={draft ? { ...work, artist_id: draft.fields.find(([n]) => n === "artist_id")?.[1] || undefined } : work}
              typedArtist={draft?.fields.find(([n]) => n === "artist_name")?.[1]}
            />
            {needs && (
              <div className="field">
                <label htmlFor="ready">
                  Ready to publish: {PARTS - needs.length} of {PARTS}
                </label>
                <progress id="ready" max={PARTS} value={PARTS - needs.length} />
                <p className="hint">{needs.length ? `Still needed: ${needs.join(", ")}. You can save without these.` : "Everything is there."}</p>
              </div>
            )}
            <p className="row-actions">
              <button type="submit">Save</button>
              {canPublish && needs && (
                <button type="submit" name="then" value="publish" className="button-quiet" disabled={needs.length > 0}>
                  Save and publish
                </button>
              )}
            </p>
          </fieldset>
          <p aria-live="polite" className={status.error || state.error ? "error" : "hint"}>
            {status.error ?? state.error ?? status.note}
          </p>
        </form>
      </section>
    </>
  );
}
