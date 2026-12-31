"use client";

import { useEffect } from "react";

/** Tells the API that the conversation was opened, once the page is really on screen: a page loaded ahead of a click is not read. */
export function MarkRead({ action, last }: { action: () => Promise<void>; last: string | undefined }) {
  useEffect(() => {
    if (last) void action();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each new last message
  }, [last]);
  return null;
}
