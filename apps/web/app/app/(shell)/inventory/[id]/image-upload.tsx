"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { addImage, presignImage } from "../actions";

async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** One file: signed by the API, sent straight to Cloudinary, then recorded. Returns the works that already have it. */
export async function uploadImage(artworkId: string, file: File, altText: string, credit: string) {
  const signed = await presignImage(artworkId);
  if (signed.error || !signed.data) throw new Error(signed.error ?? "Could not start the upload");
  const body = new FormData();
  for (const [k, v] of Object.entries(signed.data.fields)) body.append(k, String(v));
  body.append("file", file);
  const res = await fetch(signed.data.url, { method: "POST", body });
  const up = await res.json();
  if (!res.ok) throw new Error(up?.error?.message ?? `${file.name} was not accepted`);
  const saved = await addImage(artworkId, {
    public_id: up.public_id,
    version: up.version,
    signature: up.signature,
    width: up.width,
    height: up.height,
    sha256: await sha256(file),
    alt_text: altText,
    credit,
  });
  if (saved.error) throw new Error(saved.error);
  return saved.data?.duplicates ?? [];
}

/**
 * S-INV-04 upload: each file goes from the browser straight to Cloudinary (private), then the API records it.
 * Needs JavaScript; there is no form-post fallback for files this size.
 */
export function ImageUpload({ artworkId }: { artworkId: string }) {
  const router = useRouter();
  const [status, setStatus] = useState<{ error?: string; note?: string }>({});
  const [busy, setBusy] = useState(false);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const files = data.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return setStatus({ error: "Choose one or more images." });
    setBusy(true);
    setStatus({ note: `Uploading ${files.length} image${files.length > 1 ? "s" : ""}…` });
    const notes: string[] = [];
    try {
      for (const file of files) {
        const duplicates = await uploadImage(artworkId, file, String(data.get("alt_text") ?? ""), String(data.get("credit") ?? ""));
        for (const d of duplicates) notes.push(`${file.name} is also on ${d.title} (${d.inventory_no}).`);
      }
      form.reset();
      setStatus({ note: ["Uploaded.", ...notes].join(" ") });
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
        <label htmlFor="files">Images</label>
        <input id="files" name="files" type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple disabled={busy} />
      </div>
      <div className="grid-3">
        <div className="field">
          <label htmlFor="alt_text">Description for screen readers</label>
          <input id="alt_text" name="alt_text" maxLength={500} disabled={busy} />
        </div>
        <div className="field">
          <label htmlFor="credit">Photo credit</label>
          <input id="credit" name="credit" maxLength={300} disabled={busy} />
        </div>
      </div>
      <button type="submit" disabled={busy}>
        Upload
      </button>
      <p aria-live="polite" className={status.error ? "error" : "hint"}>
        {status.error ?? status.note}
      </p>
    </form>
  );
}
