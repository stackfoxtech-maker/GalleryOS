"use client";

import { useEffect, useState } from "react";

// Web NFC (Chrome on Android) is not in TypeScript's DOM types yet.
interface NdefTagWriter {
  write(message: { records: { recordType: "url"; data: string }[] }): Promise<void>;
  makeReadOnly(): Promise<void>;
}
declare global {
  interface Window {
    NDEFReader?: new () => NdefTagWriter;
  }
}

export function NfcWriter({ url }: { url: string }) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [lock, setLock] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => setSupported(typeof window.NDEFReader === "function"), []);

  async function write() {
    const tag = new window.NDEFReader!();
    setBusy(true);
    try {
      setStatus("Hold the tag against the back of the phone.");
      await tag.write({ records: [{ recordType: "url", data: url }] });
      if (lock) {
        setStatus("Written. Keep holding the tag while it locks.");
        await tag.makeReadOnly();
      }
      setStatus(`Done: the tag is written${lock ? " and locked" : ""}. Tap it with any phone to check it opens the story page.`);
    } catch (e) {
      setStatus(`The tag was not ${lock ? "fully " : ""}written: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>Write an NFC tag</h1>
      <p>This tag will open:</p>
      <p>
        <code>{url}</code>
      </p>
      {supported === false && (
        <p>
          This phone or browser cannot write NFC tags. Use Chrome on Android, or write the address above with an NFC
          app such as NXP TagWriter, and lock the tag there.
        </p>
      )}
      {supported && (
        <>
          <p>
            <label>
              <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} disabled={busy} /> Lock
              the tag after writing
            </label>
          </p>
          <p>
            Locking is permanent: nobody, including you, can rewrite a locked tag. Leave it on for tags fixed to wall
            labels, so no one can point them somewhere else.
          </p>
          <button type="button" onClick={write} disabled={busy}>
            Write tag
          </button>
        </>
      )}
      <p role="status" aria-live="polite">
        {status}
      </p>
    </main>
  );
}
