"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { IMAGE_ROLES } from "../../../../../lib/images";
import { sendToCloudinary } from "../../../upload";
import { addImage, presignImage, replaceImage, type Pictured } from "../actions";

export const PICTURES = "image/jpeg,image/png,image/webp,image/heic";

export async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Signed by the API, then sent straight to Cloudinary: what the API needs to record it. */
async function upload(kind: Pictured, id: string, file: File) {
  const signed = await presignImage(kind, id);
  if (signed.error || !signed.data) throw new Error(signed.error ?? "Could not start the upload");
  return { ...(await sendToCloudinary(file, signed.data)), sha256: await sha256(file) };
}

/** One new picture. Returns the works that already have it. */
export async function uploadImage(kind: Pictured, id: string, file: File, altText: string, credit: string, role?: string) {
  const saved = await addImage(kind, id, { ...(await upload(kind, id, file)), alt_text: altText, credit, role });
  if (saved.error) throw new Error(saved.error);
  return saved.data?.duplicates ?? [];
}

/** Another file for the same picture: its words, its place and what links to it stay. Works from the moment a file is chosen. */
export function ReplaceImage({ kind, id, mediaId, n }: { kind: Pictured; id: string; mediaId: string; n: number }) {
  const router = useRouter();
  const [status, setStatus] = useState<{ error?: string; note?: string }>({});
  async function replace(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    setStatus({ note: "Uploading…" });
    try {
      const saved = await replaceImage(kind, id, mediaId, await upload(kind, id, file));
      if (saved.error) throw new Error(saved.error);
      setStatus({ note: "Replaced." });
      router.refresh();
    } catch (e) {
      setStatus({ error: e instanceof Error ? e.message : "The upload failed" });
    } finally {
      input.value = "";
    }
  }
  return (
    <div className="field">
      <label htmlFor={`replace-${mediaId}`}>
        Replace the file<span className="visually-hidden"> of image {n}</span>
      </label>
      <input id={`replace-${mediaId}`} type="file" accept={PICTURES} disabled={status.note === "Uploading…"} onChange={(e) => replace(e.currentTarget)} />
      <p aria-live="polite" className={status.error ? "error" : "hint"}>
        {status.error ?? status.note}
      </p>
    </div>
  );
}

/**
 * S-INV-04 upload: each file goes from the browser straight to Cloudinary (private), then the API records it.
 * Needs JavaScript; there is no form-post fallback for files this size.
 */
export function ImageUpload({ kind, id }: { kind: Pictured; id: string }) {
  const router = useRouter();
  const [status, setStatus] = useState<{ error?: string; note?: string }>({});
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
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
        const duplicates = await uploadImage(kind, id, file, String(data.get("alt_text") ?? ""), String(data.get("credit") ?? ""), String(data.get("role") ?? "") || undefined);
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
    <form onSubmit={submit} aria-busy={busy}>
      <div className="field">
        <label htmlFor="files">Images</label>
        <input id="files" name="files" type="file" accept={PICTURES} multiple disabled={busy} />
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
        {kind === "artworks" && (
          <div className="field">
            <label htmlFor="role">What they show</label>
            <select id="role" name="role" defaultValue="view" disabled={busy}>
              {Object.entries(IMAGE_ROLES).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        )}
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
