"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { sendToCloudinary } from "../../upload";
import { presignPicture, savePicture } from "./actions";

/** The cover or the logo: from the browser straight to Cloudinary (private), then recorded. Needs JavaScript, like the artwork upload. */
export function PictureUpload({ kind }: { kind: "cover" | "logo" }) {
  const router = useRouter();
  const [status, setStatus] = useState<{ error?: string; note?: string }>({});
  const [busy, setBusy] = useState(false);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get("file");
    if (!(file instanceof File) || !file.size) return setStatus({ error: "Choose an image." });
    setBusy(true);
    setStatus({ note: "Uploading…" });
    try {
      const signed = await presignPicture();
      if (signed.error || !signed.data) throw new Error(signed.error ?? "Could not start the upload");
      const saved = await savePicture(kind, await sendToCloudinary(file, signed.data));
      if (saved.error) throw new Error(saved.error);
      form.reset();
      setStatus({ note: "Uploaded." });
      router.refresh();
    } catch (e) {
      setStatus({ error: e instanceof Error ? e.message : "The upload failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={upload} aria-busy={busy}>
      <div className="field">
        <label htmlFor={`${kind}-file`}>{kind === "cover" ? "Cover image" : "Logo"}</label>
        <input id={`${kind}-file`} name="file" type="file" accept="image/jpeg,image/png,image/webp,image/heic" disabled={busy} />
      </div>
      <button type="submit" className="button-quiet" disabled={busy}>
        Upload
      </button>
      <p aria-live="polite" className={status.error ? "error" : "hint"}>
        {status.error ?? status.note}
      </p>
    </form>
  );
}
