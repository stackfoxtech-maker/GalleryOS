"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { About } from "../../../../../../lib/links";
import { sendToCloudinary } from "../../../../upload";
import { addFile, presignFile } from "./actions";
import { LinkFields, type Cover } from "./fields";

const MB = 100;

/**
 * The gallery's own video or voice note, from the browser straight to private storage. On a phone the file field
 * offers to record one.
 * shortcut: one request of up to 100 MB; send it in parts when people upload over bad connections and need to resume.
 */
export function FileUpload({ kind: about, id, covers }: { kind: About; id: string; covers: Cover[] }) {
  const router = useRouter();
  const [status, setStatus] = useState<{ error?: string; note?: string }>({});
  const [busy, setBusy] = useState(false);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("media");
    data.delete("media"); // it goes to the storage, not through our server
    if (!(file instanceof File) || !file.size) return setStatus({ error: "Choose a video or a sound file." });
    const kind = file.type.split("/")[0];
    if (kind !== "video" && kind !== "audio") return setStatus({ error: "This is not a video or a sound file." });
    if (file.size > MB * 1024 * 1024) return setStatus({ error: `The file is larger than ${MB} MB. Make it shorter, or put it on YouTube or Vimeo and paste its address.` });
    setBusy(true);
    setStatus({ note: "Uploading…" });
    try {
      const signed = await presignFile(about, id);
      if (!signed.data) throw new Error(signed.error);
      const { public_id, version, signature } = await sendToCloudinary(file, signed.data);
      const saved = await addFile(about, id, { kind, public_id, version, signature }, data);
      if (saved.error) throw new Error(saved.error);
      form.reset();
      setStatus({ note: "Added." });
      router.refresh();
    } catch (e) {
      setStatus({ error: e instanceof Error && e.message ? e.message : "The upload failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={upload} aria-busy={busy}>
      <fieldset disabled={busy} className="plain">
        <div className="field">
          <label htmlFor="media">Video or voice note, up to {MB} MB</label>
          <input id="media" name="media" type="file" accept="video/*,audio/*" required />
        </div>
        <LinkFields kind={about} at="file" covers={covers} file />
        <button type="submit">Upload</button>
      </fieldset>
      <p aria-live="polite" className={status.error ? "error" : "hint"}>
        {status.error ?? status.note}
      </p>
    </form>
  );
}
