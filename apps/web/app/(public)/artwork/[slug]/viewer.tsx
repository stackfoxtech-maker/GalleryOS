"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type WheelEvent } from "react";

export interface Picture {
  thumb: string | null;
  large: string | null;
  zoom: string | null;
  alt: string;
  credit: string | null;
  width: number | null;
  height: number | null;
}

const MAX = 8;
const still = { scale: 1, x: 0, y: 0 };

/**
 * WEB-015: the pictures, each opening in a viewer that zooms by wheel, pinch, double tap, buttons and keys, and moves by dragging.
 * Without a script they are links to the large picture. shortcut: one picture of up to 4,096 pixels a side, not tiles; make tiles when masters get larger.
 */
export function Viewer({ pictures }: { pictures: Picture[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<Picture | null>(null);
  const [view, setView] = useState(still);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const [main, ...more] = pictures;

  function show(p: Picture) {
    setOpen(p);
    setView(still);
    dialog.current?.showModal();
  }
  /** Zooms by `factor`; the point (x, y), measured from the middle of the stage, stays where it is. */
  function zoom(factor: number, x = 0, y = 0) {
    setView((v) => {
      const scale = Math.min(MAX, Math.max(1, v.scale * factor));
      const by = scale / v.scale;
      return scale === 1 ? still : { scale, x: x - (x - v.x) * by, y: y - (y - v.y) * by };
    });
  }
  const move = (dx: number, dy: number) => setView((v) => (v.scale === 1 ? v : { ...v, x: v.x + dx, y: v.y + dy }));
  function fromMiddle(stage: HTMLElement, x: number, y: number): [number, number] {
    const box = stage.getBoundingClientRect();
    return [x - box.left - box.width / 2, y - box.top - box.height / 2];
  }

  function dragged(e: PointerEvent<HTMLDivElement>) {
    const before = fingers.current.get(e.pointerId);
    if (!before) return;
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    const now = { x: e.clientX, y: e.clientY };
    fingers.current.set(e.pointerId, now);
    if (!other) return move(now.x - before.x, now.y - before.y);
    const apart = (p: { x: number; y: number }) => Math.hypot(p.x - other.x, p.y - other.y) || 1;
    zoom(apart(now) / apart(before), ...fromMiddle(e.currentTarget, (now.x + other.x) / 2, (now.y + other.y) / 2));
  }
  const lift = (e: PointerEvent) => fingers.current.delete(e.pointerId);
  const keys: Record<string, () => void> = {
    "+": () => zoom(1.5), "=": () => zoom(1.5), "-": () => zoom(1 / 1.5), "0": () => setView(still),
    ArrowLeft: () => move(80, 0), ArrowRight: () => move(-80, 0), ArrowUp: () => move(0, 80), ArrowDown: () => move(0, -80),
  };
  function pressed(e: KeyboardEvent) {
    const act = keys[e.key];
    if (!act || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    act();
  }
  const link = (p: Picture, inside: ReactNode) => (
    <a
      href={p.zoom ?? p.large ?? undefined}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return; // in a new tab, as with any link
        e.preventDefault();
        show(p);
      }}
    >
      {inside}
    </a>
  );

  return (
    <>
      {main?.large && (
        <figure>
          {link(
            main,
            <>
              <img src={main.large} alt={main.alt} width={main.width ?? undefined} height={main.height ?? undefined} />
              <span className="hint">Look closer</span>
            </>,
          )}
          {main.credit && <figcaption className="hint">Photo: {main.credit}</figcaption>}
        </figure>
      )}
      {more.length > 0 && (
        <ul className="artwork-thumbs">
          {more.map((p, n) => (
            <li key={n}>{link(p, <img src={p.thumb ?? undefined} alt={p.alt} loading="lazy" />)}</li>
          ))}
        </ul>
      )}
      <dialog ref={dialog} className="viewer" aria-label="Look closer" onKeyDown={pressed} onClose={() => setOpen(null)}>
        <div className="row-actions">
          <button type="button" className="button-quiet" aria-label="Zoom in" onClick={() => zoom(1.5)}>
            +
          </button>
          <button type="button" className="button-quiet" aria-label="Zoom out" onClick={() => zoom(1 / 1.5)}>
            −
          </button>
          <span role="status" className="hint">
            {Math.round(view.scale * 100)}%
          </span>
          <span className="spacer" />
          <button type="button" className="button-quiet" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        <div
          className="viewer-stage"
          onWheel={(e: WheelEvent<HTMLDivElement>) => zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, ...fromMiddle(e.currentTarget, e.clientX, e.clientY))}
          onDoubleClick={(e) => (view.scale > 1 ? setView(still) : zoom(3, ...fromMiddle(e.currentTarget, e.clientX, e.clientY)))}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          }}
          onPointerMove={dragged}
          onPointerUp={lift}
          onPointerCancel={lift}
        >
          {open && <img src={open.zoom ?? open.large ?? undefined} alt={open.alt} draggable={false} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} />}
        </div>
      </dialog>
    </>
  );
}
