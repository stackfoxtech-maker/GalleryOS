"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { SUGGESTED, type Suggestion } from "./browse";

const KEY = "recent-searches";
const recent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return []; // storage is off or holds something else
  }
};
const remember = (typed: string) => {
  if (!typed) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([typed, ...recent().filter((r) => r !== typed)].slice(0, 5)));
  } catch {
    // storage is off
  }
};
const NAMES: Record<Suggestion["kind"], string> = { artist: "Artist", gallery: "Gallery", show: "Show", work: "Work" };

/**
 * Search with suggestions from public names; before typing, this browser's own last searches. A plain form without script.
 * The list is ours and not a datalist, because browsers hide what does not contain the typed letters: "आशा" would never show Asha Rao.
 */
export function SearchBox({ value = "" }: { value?: string }) {
  const id = useId();
  const router = useRouter();
  const [q, setQ] = useState(value);
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<{ name: string; note: string; href: string }[]>([]);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    if (!open) return;
    const show = (list: typeof options) => {
      setOptions(list);
      setActive(-1);
    };
    const typed = q.trim();
    if (typed.length < 2) return show(recent().map((name) => ({ name, note: "Searched before", href: `/search?${new URLSearchParams({ q: name })}` })));
    const stop = new AbortController();
    const wait = setTimeout(async () => {
      try {
        const res = await fetch(`/search/suggest?q=${encodeURIComponent(typed)}`, { signal: stop.signal });
        if (res.ok) show(((await res.json()) as Suggestion[]).map((s) => ({ name: s.name, note: NAMES[s.kind], href: SUGGESTED[s.kind] + s.slug })));
      } catch {
        // typed on, or offline: the box still searches
      }
    }, 150);
    return () => {
      clearTimeout(wait);
      stop.abort();
    };
  }, [q, open]);

  const shown = open && options.length > 0;
  const go = (href: string) => {
    setOpen(false);
    router.push(href);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && shown) {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!shown) return setOpen(true);
      // One place more than there are options: the typed text itself.
      const places = options.length + 1;
      setActive((active + 1 + (e.key === "ArrowDown" ? 1 : -1) + places) % places - 1);
    } else if (e.key === "Enter" && shown && options[active]) {
      e.preventDefault();
      go(options[active].href);
    }
  };

  return (
    <form action="/search" role="search" className="search-box" onSubmit={() => remember(q.trim())}>
      <label htmlFor={id} className="visually-hidden">
        Search works, artists and galleries
      </label>
      <div>
        <input
          id={id}
          name="q"
          type="search"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(-1); // what was chosen belongs to the text before
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={shown}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={shown && active >= 0 ? `${id}-${active}` : undefined}
          placeholder="Works, artists, galleries"
          maxLength={100}
          autoComplete="off"
          required
        />
        <ul id={`${id}-list`} role="listbox" aria-label="Suggestions" hidden={!shown}>
          {options.map((o, i) => (
            // The press comes before the box loses the focus, which closes the list.
            <li key={o.href} id={`${id}-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => e.preventDefault()} onClick={() => go(o.href)}>
              {o.name} <span className="hint">{o.note}</span>
            </li>
          ))}
        </ul>
      </div>
      <button className="button-quiet">Search</button>
    </form>
  );
}
