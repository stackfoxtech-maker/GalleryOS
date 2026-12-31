export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];
const NAMES: Record<Day, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };

export interface Opening {
  timezone: string;
  /** Opening and closing time of each open day, "11:00". A day that is missing is closed. */
  hours: Partial<Record<Day, [string, string]>>;
  /** Holidays: closed from the first to the last day, both included. */
  closed: { from: string; to: string; reason: string | null }[];
}

/** S-PUB-05 "Closed now: shows next opening time", by the clock where the place is. null when it lists no hours. */
export function openStatus(place: Opening, now = new Date()): { open: boolean; text: string } | null {
  if (!Object.keys(place.hours).length) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: place.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const time = `${parts.hour}:${parts.minute}`;
  // Whole days from here on, so UTC arithmetic on the local date is safe from clock changes.
  const today = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  const on = (ahead: number) => {
    const date = new Date(today + ahead * 86_400_000);
    const iso = date.toISOString().slice(0, 10);
    const day = DAYS[(date.getUTCDay() + 6) % 7]!;
    return { iso, day, hours: place.hours[day], holiday: place.closed.find((c) => c.from <= iso && iso <= c.to) };
  };
  const first = on(0);
  if (first.hours && !first.holiday && first.hours[0] <= time && time < first.hours[1]) return { open: true, text: `Open now, closes at ${first.hours[1]}` };
  const why = first.holiday ? `Closed today${first.holiday.reason ? ` for ${first.holiday.reason}` : ""}` : "Closed now";
  for (let ahead = 0; ahead <= 60; ahead++) {
    const { iso, day, hours, holiday } = on(ahead);
    if (!hours || holiday || (ahead === 0 && hours[0] <= time)) continue;
    const when = ahead === 0 ? "today" : ahead === 1 ? "tomorrow" : ahead < 7 ? `on ${NAMES[day]}` : `on ${new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "UTC" })}`;
    return { open: false, text: `${why}, opens ${when} at ${hours[0]}` };
  }
  return { open: false, text: why };
}
