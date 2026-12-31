"use client";

import type { LeafletMouseEvent, Map as LeafletMap, Marker } from "leaflet";
import { useEffect, useRef, useState } from "react";
import { MAP_TILES, type Pin } from "../../../../lib/map";
import { startMap } from "../../../pin-map";

const written = (p: Pin) => `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
const INDIA: [number, number] = [22.5, 79];

/** LST-012: where a place is, typed, pressed on a map, or taken from the phone of whoever stands there. */
export function PinField({ name, pin }: { name: string; pin?: Pin | null }) {
  const [value, setValue] = useState(pin ? written(pin) : "");
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const place = useRef<((at: Pin) => void) | null>(null);

  useEffect(() => {
    if (!open) return;
    let map: LeafletMap | null = null;
    let gone = false;
    startMap(box.current!)
      .then(({ L, map: made }) => {
        map = made;
        if (gone) return made.remove();
        let marker: Marker | null = null;
        const put = (at: Pin) => {
          marker?.remove();
          marker = L.marker([at.lat, at.lng], { icon: L.divIcon({ className: "pin", iconSize: [28, 28] }), keyboard: false }).addTo(made);
        };
        const typed = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(value);
        if (typed) {
          const at = { lat: Number(typed[1]), lng: Number(typed[2]) };
          made.setView([at.lat, at.lng], 17);
          put(at);
        } else made.setView(INDIA, 4);
        made.on("click", (e: LeafletMouseEvent) => {
          const at = e.latlng.wrap();
          put(at);
          setValue(written(at));
        });
        place.current = (at) => {
          made.setView([at.lat, at.lng], 17);
          put(at);
        };
      })
      .catch(() => setNote("The map could not be loaded. Type the numbers or paste a Google Maps link."));
    return () => {
      gone = true;
      place.current = null;
      map?.remove();
    };
    // The map starts at what is written; after that it writes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function here() {
    setNote("Looking for where you are…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const at = { lat: coords.latitude, lng: coords.longitude };
        setValue(written(at));
        place.current?.(at);
        setNote(`Found, to within ${Math.round(coords.accuracy)} m. Check it before you save.`);
      },
      () => setNote("Your device did not say where you are. Type the numbers or paste a Google Maps link."),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  return (
    <div className="field">
      <label htmlFor={name}>Pin on the map</label>
      <input id={name} name={name} value={value} onChange={(e) => setValue(e.target.value)} maxLength={2000} placeholder="18.520430, 73.856744" aria-describedby={`${name}-hint`} />
      <p id={`${name}-hint`} className="hint">
        Paste the long address of your place on Google Maps, or type its two numbers. Move the pin when you change the address.
      </p>
      <p className="row-actions">
        {MAP_TILES && (
          <button type="button" className="button-quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Close the map" : "Choose on the map"}
          </button>
        )}
        <button type="button" className="button-quiet" onClick={here}>
          I am there now
        </button>
      </p>
      <p role="status" className="hint">
        {note}
      </p>
      {open && (
        <>
          <p className="hint">Zoom in and press where the entrance is.</p>
          <div ref={box} className="map" />
        </>
      )}
    </div>
  );
}
