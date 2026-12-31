"use client";

import { useEffect, useRef, useState } from "react";

const boxes = (el: HTMLElement | null) => [...(el?.closest("form")?.querySelectorAll<HTMLInputElement>('input[name="id"]') ?? [])];

/** How many rows are ticked and, when the boxes carry a price, what they come to. */
export function Ticked({ what = "work" }: { what?: string }) {
  const here = useRef<HTMLParagraphElement>(null);
  const [text, setText] = useState("");
  const [all, setAll] = useState(false);

  function count() {
    const ticked = boxes(here.current).filter((b) => b.checked);
    const sums = new Map<string, number>();
    for (const { dataset } of ticked) if (dataset.price) sums.set(dataset.currency!, (sums.get(dataset.currency!) ?? 0) + Number(dataset.price));
    const total = [...sums].map(([currency, minor]) => new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 100)).join(" and ");
    setAll(ticked.length > 0 && ticked.length === boxes(here.current).length);
    setText(ticked.length ? `${ticked.length} ${ticked.length === 1 ? what : `${what}s`} ticked${total && `, ${total} in all`}` : "");
  }
  useEffect(() => {
    const form = here.current!.closest("form")!;
    form.addEventListener("change", count);
    count(); // the browser may bring ticks back with the page
    return () => form.removeEventListener("change", count);
  }, []);

  return (
    <p ref={here} className="row-actions">
      <button
        type="button"
        className="button-quiet"
        onClick={() => {
          for (const box of boxes(here.current)) box.checked = !all;
          count();
        }}
      >
        {all ? "Untick all" : "Tick all on this page"}
      </button>
      <span role="status">{text}</span>
    </p>
  );
}
