/**
 * Works typed on this device and not in the gallery yet (S-INV-03 "autosave draft", "offline on mobile: draft queued"),
 * with their pictures, in the browser's own database. Each belongs to one person in one gallery.
 */
export interface Draft {
  /** Also the work's id once it is saved, so sending it twice makes one work. */
  id: string;
  tenant: string;
  user: string;
  fields: [string, string][];
  files: File[];
  publish: boolean;
  /** Finished, and waiting for a connection. */
  queued: boolean;
  /** Why the gallery refused it. */
  error?: string;
  at: number;
}

const KEEP = 30 * 864e5;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("gallery-os", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("drafts", mode);
      const request = work(tx.objectStore("drafts"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? request.error);
    });
  } finally {
    db.close();
  }
}

const changed = () => window.dispatchEvent(new Event("drafts"));

/** Newest first. Those nobody came back to for 30 days are removed; what waits to be sent stays. */
export async function listDrafts(tenant: string, user: string): Promise<Draft[]> {
  const all = await run<Draft[]>("readonly", (s) => s.getAll());
  const old = all.filter((d) => !d.queued && d.at < Date.now() - KEEP);
  for (const d of old) await run("readwrite", (s) => s.delete(d.id));
  return all.filter((d) => d.tenant === tenant && d.user === user && !old.includes(d)).sort((a, b) => b.at - a.at);
}

export async function keepDraft(draft: Draft): Promise<void> {
  await run("readwrite", (s) => s.put(draft));
  changed();
}

export async function dropDraft(id: string): Promise<void> {
  await run("readwrite", (s) => s.delete(id));
  changed();
}

export const titleOf = (d: Draft) => d.fields.find(([name]) => name === "title")?.[1].trim() || "A work without a title";

/** Ids sort by time here (uuid version 7): the list shows the newest works first. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let time = Date.now();
  for (let i = 5; i >= 0; i--) {
    bytes[i] = time % 256;
    time = Math.floor(time / 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

/** No answer at all, as opposed to a refusal. The words differ per browser. */
export const noConnection = (e: unknown) => !navigator.onLine || (e instanceof TypeError && /fetch|network|load failed/i.test(e.message));
