"use client";

import { useState } from "react";

/** The phone's own share sheet, or the link copied where there is none. */
export function ShareButton({ path, title }: { path: string; title: string }) {
  const [note, setNote] = useState("");
  async function share() {
    const url = new URL(path, location.origin).href;
    try {
      if (navigator.share) await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        setNote("Link copied");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNote(url); // closed the sheet: nothing to say
    }
  }
  return (
    <>
      <button type="button" className="button-quiet" onClick={share}>
        Share
      </button>
      <span role="status" className="hint">
        {note}
      </span>
    </>
  );
}
