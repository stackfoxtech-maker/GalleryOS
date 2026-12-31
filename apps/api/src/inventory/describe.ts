export interface WorkFacts {
  artist: string;
  title: string;
  year_made: number | null;
  medium: string | null;
  height_mm: number | null;
  width_mm: number | null;
  depth_mm: number | null;
}

/** "90 × 60 cm", or empty when nobody measured it. */
export function sizeOf(w: Pick<WorkFacts, "height_mm" | "width_mm" | "depth_mm">): string {
  const size = [w.height_mm, w.width_mm, w.depth_mm].filter(Boolean).map((mm) => mm! / 10).join(" × ");
  return size && `${size} cm`;
}

/** A work in one line, as every document names it: "Asha Rao, Monsoon, 2024, Oil on canvas, 90 × 60 cm, copy 3/25". */
export function describeWork(w: WorkFacts, copy?: string | null | false): string {
  return [w.artist, w.title, w.year_made, w.medium, sizeOf(w), copy].filter(Boolean).join(", ");
}

export const defaultHsn = (category: string) => (category === "painting" || category === "drawing" ? "9701" : null); // §29.3; the rest map with a CA
