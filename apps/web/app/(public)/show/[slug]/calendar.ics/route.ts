import { loadShow } from "../show";

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
const plain = (day: string) => day.replaceAll("-", "");
/** RFC 5545 text: these characters mean something else in a calendar file. */
const text = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

/** S-PUB-08 "add to calendar": the days of the show, and its opening evening as an event of two hours. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const show = await loadShow((await params).slug);
  if (!show) return new Response("Not found", { status: 404 });
  const url = `${process.env.SITE_URL ?? new URL(request.url).origin}/show/${show.slug}`;
  const after = new Date(Date.parse(`${show.ends_on}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10); // DTEND is the day after
  const where = [show.venue.name, show.venue.address, show.venue.city].filter(Boolean).join(", ");
  const event = (id: string, title: string, when: string[]) => [
    "BEGIN:VEVENT",
    `UID:${show.slug}-${id}@galleryos`,
    `DTSTAMP:${stamp(new Date())}`,
    ...when,
    `SUMMARY:${text(`${title} · ${show.gallery.name}`)}`,
    `LOCATION:${text(where)}`,
    `URL:${url}`,
    "END:VEVENT",
  ];
  const opening = show.opening_at && new Date(show.opening_at);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Gallery OS//Shows//EN",
    ...event("days", show.title, [`DTSTART;VALUE=DATE:${plain(show.starts_on)}`, `DTEND;VALUE=DATE:${plain(after)}`, "TRANSP:TRANSPARENT"]),
    ...(opening ? event("opening", `Opening: ${show.title}`, [`DTSTART:${stamp(opening)}`, `DTEND:${stamp(new Date(opening.getTime() + 7_200_000))}`]) : []),
    "END:VCALENDAR",
  ];
  return new Response(`${lines.join("\r\n")}\r\n`, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${show.slug}.ics"` } });
}
