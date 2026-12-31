"use client";

import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MAP_CREDIT, MAP_TILES, type MapPin } from "../lib/map";

type Leaflet = typeof import("leaflet");
const NEAR = 44; // pixels: closer pins become one circle with a number

export async function startMap(el: HTMLElement): Promise<{ L: Leaflet; map: LeafletMap }> {
  const module = await import("leaflet");
  const L = (module.default ?? module) as Leaflet;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const map = L.map(el, { scrollWheelZoom: false, ...(still && { zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, inertia: false }) });
  map.once("focus", () => map.scrollWheelZoom.enable()); // until then the wheel scrolls the page
  map.attributionControl.setPrefix(false);
  L.tileLayer(MAP_TILES, { attribution: MAP_CREDIT, maxZoom: 19 }).addTo(map);
  return { L, map };
}

/** Pins that would overlap at this zoom, together. */
function clusters(map: LeafletMap, pins: MapPin[]) {
  const out: { x: number; y: number; pins: MapPin[] }[] = [];
  for (const pin of pins) {
    const { x, y } = map.project([pin.lat, pin.lng]);
    const near = out.find((c) => Math.hypot(c.x - x, c.y - y) < NEAR);
    if (near) near.pins.push(pin);
    else out.push({ x, y, pins: [pin] });
  }
  return out;
}

/** What a pin says when pressed. Made of nodes, never of HTML text: the names are other people's words. */
function popup(pins: MapPin[]): HTMLElement {
  const list = document.createElement("ul");
  list.className = "pin-list";
  for (const pin of pins.slice(0, 30)) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = pin.href;
    link.textContent = pin.title;
    item.append(link, ...pin.lines.filter(Boolean).map((line) => Object.assign(document.createElement("div"), { textContent: line })));
    list.append(item);
  }
  if (pins.length > 30) list.append(Object.assign(document.createElement("li"), { textContent: `And ${pins.length - 30} more` }));
  return list;
}

/**
 * LST-009: places on a map. The same page always lists them too, so nothing is only here.
 * `area` is the part of the map a search was limited to; `search` is that search's address without it, and adds "Search this area".
 * `tap` waits with the provider's pictures until someone asks for the map.
 */
export function PinMap({ pins, label, area, search, tap = false }: { pins: MapPin[]; label: string; area?: string; search?: string; tap?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const started = useRef<{ L: Leaflet; map: LeafletMap; layer: LayerGroup } | null>(null);
  const router = useRouter();
  const [open, setOpen] = useState(!tap);
  const [ready, setReady] = useState(false);
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    if (!open) return;
    let gone = false;
    startMap(box.current!)
      .then(({ L, map }) => {
        if (gone) return map.remove();
        const [south, west, north, east] = (area ?? "").split(",").map(Number);
        if (east !== undefined) map.fitBounds([[south!, west!], [north!, east]]);
        else map.fitBounds(L.latLngBounds(pins.map((p) => [p.lat, p.lng])), { padding: [40, 40], maxZoom: 15 });
        started.current = { L, map, layer: L.layerGroup().addTo(map) };
        map.on("dragend zoomend", () => setMoved(true));
        setReady(true);
      })
      .catch(() => setOpen(false)); // the script did not arrive: the list is still there
    return () => {
      gone = true;
      started.current?.map.remove();
      started.current = null;
      setReady(false);
    };
    // Only once: a new search keeps the map where the visitor left it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!ready || !started.current) return;
    const { L, map, layer } = started.current;
    const draw = () => {
      layer.clearLayers();
      for (const { pins: group } of clusters(map, pins)) {
        const bounds = L.latLngBounds(group.map((p) => [p.lat, p.lng]));
        const many = group.length > 1;
        const name = many ? `${group.length} places here` : group[0]!.title;
        const icon = L.divIcon({ className: many ? "pin pin-many" : "pin", html: many ? String(group.length) : "", iconSize: many ? [36, 36] : [28, 28] });
        const marker = L.marker(many ? bounds.getCenter() : [group[0]!.lat, group[0]!.lng], { icon, title: name }).addTo(layer);
        marker.getElement()?.setAttribute("aria-label", name);
        // The same building stays one circle however close you go: it lists them instead.
        const apart = map.project(bounds.getNorthEast(), map.getMaxZoom()).distanceTo(map.project(bounds.getSouthWest(), map.getMaxZoom())) >= NEAR;
        if (many && apart && map.getZoom() < map.getMaxZoom()) {
          const closer = () => map.fitBounds(bounds, { padding: [40, 40] });
          marker.on("click", closer);
          marker.on("keypress", (e) => {
            if (!["Enter", " "].includes(e.originalEvent.key)) return;
            e.originalEvent.preventDefault();
            map.getContainer().focus({ preventScroll: true }); // this circle is about to go
            closer();
          });
        } else marker.bindPopup(popup(group));
      }
    };
    draw();
    map.on("zoomend", draw);
    return () => void map.off("zoomend", draw);
  }, [ready, pins]);

  function searchHere() {
    const b = started.current!.map.getBounds();
    const at = [Math.max(-90, b.getSouth()), Math.max(-180, b.getWest()), Math.min(90, b.getNorth()), Math.min(180, b.getEast())].map((n) => n.toFixed(4)).join(",");
    setMoved(false);
    router.push(`${search}${search!.includes("?") ? "&" : "?"}area=${at}`, { scroll: false });
  }

  if (!open) {
    return (
      <p>
        <button type="button" className="button-quiet" onClick={() => setOpen(true)}>
          Show the map
        </button>
      </p>
    );
  }
  return (
    <section aria-label={label} className="map-box">
      <div ref={box} className="map" />
      {search && moved && (
        <button type="button" onClick={searchHere}>
          Search this area
        </button>
      )}
    </section>
  );
}
