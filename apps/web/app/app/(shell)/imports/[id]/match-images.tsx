"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { uploadImage } from "../../inventory/[id]/image-upload";

export interface Wanted {
  id: string;
  title: string;
  inventory_no: string;
  file: string;
}

const bare = (name: string) => name.toLowerCase().trim();
const stem = (name: string) => bare(name).replace(/\.[a-z0-9]+$/, "");

/** S-INV-06 image match by file name: with or without the extension, or named after the inventory number. */
export function MatchImages({ wanted }: { wanted: Wanted[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const files = new FormData(event.currentTarget).getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    setBusy(true);
    let done = 0;
    const problems: string[] = [];
    for (const file of files) {
      const work =
        wanted.find((w) => bare(w.file) === bare(file.name)) ?? wanted.find((w) => stem(w.file) === stem(file.name) || bare(w.inventory_no) === stem(file.name));
      if (!work) {
        problems.push(`${file.name} matches no work`);
        continue;
      }
      setStatus(`Uploading ${done + 1} of ${files.length}: ${file.name}`);
      try {
        await uploadImage("artworks", work.id, file, `${work.title}`, "");
        done++;
      } catch (e) {
        problems.push(`${file.name}: ${e instanceof Error ? e.message : "failed"}`);
      }
    }
    setStatus([`${done} added.`, ...problems.slice(0, 10), problems.length > 10 ? `and ${problems.length - 10} more` : ""].filter(Boolean).join(" "));
    setBusy(false);
    router.refresh();
  }

  return (
    <form onSubmit={upload} aria-busy={busy}>
      <div className="field">
        <label htmlFor="files">Images, chosen all at once</label>
        <input id="files" name="files" type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple required disabled={busy} />
      </div>
      <button type="submit" disabled={busy}>
        Match and upload
      </button>
      <p aria-live="polite" className="hint">
        {status}
      </p>
    </form>
  );
}
