/**
 * Where map pictures come from, e.g. "https://tile.example.com/{z}/{x}/{y}.png". Without it there is no map, and every list works alone.
 * Read when the site is built, because the browser asks the provider itself.
 */
export const MAP_TILES = process.env.NEXT_PUBLIC_MAP_TILES ?? "";
/** What the provider wants written on the map, as HTML. */
export const MAP_CREDIT = process.env.NEXT_PUBLIC_MAP_CREDIT || '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export interface Pin {
  lat: number;
  lng: number;
}
export interface MapPin extends Pin {
  title: string;
  href: string;
  lines: (string | null)[];
}
