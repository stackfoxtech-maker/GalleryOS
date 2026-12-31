"use client";

import { useState, useSyncExternalStore } from "react";
import { addArtist } from "./actions";

export interface ArtistOption {
  id: string;
  name: string;
  birth_year?: number | null;
}

/** Type a few letters of the name; someone new is added on the spot. A plain list until the page runs scripts. */
export function ArtistPicker({ artists, artistId, typedBefore }: { artists: ArtistOption[]; artistId?: string; typedBefore?: string }) {
  const runs = useSyncExternalStore(() => () => {}, () => true, () => false);
  const [added, setAdded] = useState<ArtistOption[]>([]);
  // Someone added here is in the page's own list too once it has reloaded.
  const all = [...artists, ...added.filter((a) => !artists.some((b) => b.id === a.id))];
  // Two artists may share a name: the year of birth, or a number, tells them apart.
  const seen = new Map<string, number>();
  const options = all.map((a) => {
    const twins = all.filter((b) => b.name.toLowerCase() === a.name.toLowerCase()).length > 1;
    const n = (seen.get(a.name.toLowerCase()) ?? 0) + 1;
    seen.set(a.name.toLowerCase(), n);
    return { id: a.id, label: twins ? `${a.name} (${a.birth_year ? `born ${a.birth_year}, ` : ""}${n})` : a.name };
  });
  const [typed, setTyped] = useState(options.find((o) => o.id === artistId)?.label ?? typedBefore ?? "");
  const [status, setStatus] = useState<{ error?: string; busy?: boolean }>({});
  const chosen = options.find((o) => o.label.toLowerCase() === typed.trim().toLowerCase());

  async function add() {
    const name = typed.trim();
    setStatus({ busy: true });
    try {
      const res = await addArtist(name);
      if (res.data) setAdded((a) => [...a, { id: res.data!.id, name }]);
      setStatus({ error: res.error });
    } catch {
      setStatus({ error: "No connection. The artist can be added when it is back." });
    }
  }

  if (!runs) {
    return (
      <select id="artist_id" name="artist_id" defaultValue={artistId ?? ""} required>
        <option value="" disabled>
          Choose an artist
        </option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <>
      <input
        id="artist_id"
        name="artist_name"
        list="artist-names"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        ref={(el) => el?.setCustomValidity(typed.trim() && !chosen ? "Choose an artist from the list, or add this one." : "")}
        maxLength={200}
        placeholder="Type a name"
        autoComplete="off"
        aria-describedby="artist-new"
        required
      />
      <input type="hidden" name="artist_id" value={chosen?.id ?? ""} />
      <datalist id="artist-names">
        {options.map((o) => (
          <option key={o.id} value={o.label} />
        ))}
      </datalist>
      <div id="artist-new" aria-live="polite">
        {typed.trim() && !chosen && (
          <p className="hint">
            Not in your artists yet.{" "}
            <button type="button" className="button-quiet" onClick={add} disabled={status.busy}>
              Add {typed.trim()}
            </button>
          </p>
        )}
        {status.error && <p className="error">{status.error}</p>}
      </div>
    </>
  );
}
