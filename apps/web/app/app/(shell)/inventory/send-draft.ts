import { dropDraft, keepDraft, noConnection, type Draft } from "../../../../lib/drafts";
import { sha256, uploadImage } from "./[id]/image-upload";
import { sendWork, setPublished } from "./actions";

export interface Note {
  text: string;
  href?: string;
}
/** `sent`: the work is in the gallery, and what still needs a look. `refused`: it is not, and why. `waiting`: no connection, or another gallery is open now, so it stays on the device. */
export type Outcome = { sent: Note[] } | { refused: string } | { waiting: true };

/** The work, then its pictures one by one, then its public page. After a break it goes on where it stopped. */
export async function sendDraft(draft: Draft): Promise<Outcome> {
  const notes: Note[] = [];
  try {
    const saved = await sendWork({ id: draft.id, tenant: draft.tenant, user: draft.user, fields: draft.fields });
    if (saved.elsewhere) {
      await keepDraft({ ...draft, queued: true });
      return { waiting: true };
    }
    if (saved.error || !saved.data) {
      await keepDraft({ ...draft, queued: false, error: saved.error });
      return { refused: saved.error ?? "The work could not be saved" };
    }
    if (saved.data.existed) notes.push({ text: "An earlier try had already saved it. Check that your last changes are there." });
    for (const file of draft.files) {
      try {
        if (saved.data.hashes.includes(await sha256(file))) continue;
        for (const d of await uploadImage("artworks", draft.id, file, "", "")) notes.push({ text: `${file.name} is also on ${d.title} (${d.inventory_no}). Is it the same work?`, href: `/app/inventory/${d.id}` });
      } catch (e) {
        if (noConnection(e)) throw e;
        notes.push({ text: `${file.name} was not added: ${e instanceof Error ? e.message : "the upload failed"}.` });
      }
    }
    if (draft.publish) {
      const published = await setPublished(draft.id, true, {});
      if (published.error) notes.push({ text: `Not public yet: ${published.error}.` });
    }
  } catch (e) {
    if (!noConnection(e)) throw e;
    await keepDraft({ ...draft, queued: true, error: undefined });
    return { waiting: true };
  }
  await dropDraft(draft.id);
  return { sent: notes };
}
