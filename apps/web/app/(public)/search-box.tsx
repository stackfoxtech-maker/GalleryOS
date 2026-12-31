"use client";

import { useEffect, useId, useState } from "react";

const KEY = "recent-searches";
const recent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return []; // storage is off or holds something else
  }
};

/** Search with suggestions from public names; before typing, this browser's own last searches. Works as a plain form without script. */
export function SearchBox({ value = "" }: { value?: string }) {
  const id = useId();
  const [q, setQ] = useState(value);
  const [options, setOptions] = useState<string[]>([]);

  useEffect(() => {
    const typed = q.trim();
    if (typed.length < 2) return setOptions(recent());
    const stop = new AbortController();
    const wait = setTimeout(async () => {
      try {
        const res = await fetch(`/search/suggest?q=${encodeURIComponent(typed)}`, { signal: stop.signal });
        if (res.ok) setOptions([...new Set(((await res.json()) as { name: string }[]).map((s) => s.name))]);
      } catch {
        // typed on, or offline: the box still searches
      }
    }, 150);
    return () => {
      clearTimeout(wait);
      stop.abort();
    };
  }, [q]);

  const remember = () => {
    const typed = q.trim();
    if (!typed) return;
    try {
      localStorage.setItem(KEY, JSON.stringify([typed, ...recent().filter((r) => r !== typed)].slice(0, 5)));
    } catch {
      // storage is off
    }
  };

  return (
    <form action="/search" role="search" className="search-box" onSubmit={remember}>
      <label htmlFor={id} className="visually-hidden">
        Search works, artists and galleries
      </label>
      <input id={id} name="q" type="search" list={`${id}-list`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Works, artists, galleries" maxLength={100} autoComplete="off" required />
      <datalist id={`${id}-list`}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
      <button className="button-quiet">Search</button>
    </form>
  );
}
