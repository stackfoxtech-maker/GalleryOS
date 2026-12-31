"use client";

import { useEffect } from "react";

/** Counts the page as viewed (event artwork_viewed), once a day in one browser tab. */
export function Seen({ slug }: { slug: string }) {
  useEffect(() => {
    const key = `seen:${slug}`;
    const day = new Date().toDateString();
    try {
      if (sessionStorage.getItem(key) === day) return;
      sessionStorage.setItem(key, day);
    } catch {
      // the browser keeps nothing; count the view anyway
    }
    void fetch(`/artwork/${slug}/seen`, { method: "POST", keepalive: true }).catch(() => undefined);
  }, [slug]);
  return null;
}
