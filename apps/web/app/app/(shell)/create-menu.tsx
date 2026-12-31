"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

/** S-DSH-01 global create. Opens without scripts; with them it closes after a choice, on Escape and on a click elsewhere. */
export function CreateMenu({ items }: { items: { href: string; label: string }[] }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = () => menu.current?.removeAttribute("open");
    const click = (e: MouseEvent) => {
      if (!menu.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !menu.current?.open) return;
      close();
      menu.current.querySelector("summary")?.focus();
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <details ref={menu} className="menu">
      <summary className="button">Create</summary>
      <ul>
        {items.map((i) => (
          <li key={i.href}>
            <Link href={i.href} onClick={() => menu.current?.removeAttribute("open")}>
              {i.label}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
