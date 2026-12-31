"use client";

import { useEffect, useMemo, useState, type DragEvent } from "react";
import { PICTURES } from "../[id]/image-upload";

/** Pictures of a work that is not saved yet: chosen, dropped or taken with the phone. The first is the main one. */
export function Pictures({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const [over, setOver] = useState(false);
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const add = (list: FileList | null) => {
    const more = [...(list ?? [])].filter((f) => PICTURES.split(",").includes(f.type) || /\.hei[cf]$/i.test(f.name));
    if (more.length) onChange([...files, ...more]);
  };
  function drop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    add(event.dataTransfer.files);
  }
  return (
    <div
      className={over ? "field drop drop-over" : "field drop"}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <label htmlFor="pictures">Pictures</label>
      <input
        id="pictures"
        type="file"
        accept={PICTURES}
        multiple
        aria-describedby="pictures-hint"
        onChange={(e) => {
          add(e.currentTarget.files);
          e.currentTarget.value = "";
        }}
      />
      <p id="pictures-hint" className="hint">
        Drop them here, choose them or take them now. The first is the main picture.
      </p>
      {files.length > 0 && (
        <ol className="drop-list">
          {files.map((f, i) => (
            <li key={urls[i]}>
              <img src={urls[i]} alt={f.name} className="thumb" />
              <button type="button" className="button-quiet" onClick={() => onChange(files.filter((g) => g !== f))}>
                Remove<span className="visually-hidden"> {f.name}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
