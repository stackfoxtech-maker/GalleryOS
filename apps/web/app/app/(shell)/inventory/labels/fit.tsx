"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Makes the words of a label smaller, down to 60 percent, until they fit; and says which still do not. */
export function Fit({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [tooLong, setTooLong] = useState<string[]>([]);
  useLayoutEffect(() => {
    const fit = () => {
      const cut: string[] = [];
      for (const words of box.current!.querySelectorAll<HTMLElement>("[data-fit]")) {
        const over = () => words.scrollHeight > words.clientHeight + 1 || words.scrollWidth > words.clientWidth + 1;
        let size = 100;
        words.style.fontSize = "";
        while (over() && size > 60) words.style.fontSize = `${(size -= 5)}%`;
        if (over()) cut.push(words.dataset.fit!);
      }
      setTooLong(cut);
    };
    fit();
    document.fonts.ready.then(() => box.current && fit());
  }, [children]);
  return (
    <>
      <p className={tooLong.length ? "banner banner-warn no-print" : "visually-hidden"} role="status">
        {tooLong.length > 0 && `Too much text for this size: ${tooLong.join(", ")}. Choose a larger label or leave out the story.`}
      </p>
      <div ref={box} className="label-sheets" tabIndex={0} role="group" aria-label="Labels as they print">{children}</div>
    </>
  );
}
