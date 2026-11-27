import { formatDate, formatTime } from "@/lib/utils";

// Session times are stored as New Zealand wall-clock date + time //

/**
 * "2026-12-03" + "06:30:00" in Pacific/Auckland -> epoch milliseconds. Asks
 * Intl for the real offset on that day, so it is right on both sides of
 * daylight saving (+12:00 in winter, +13:00 in summer).
 */
export function nzStartsAt(date: string, time: string) {
  const asUtc = Date.parse(`${date}T${time.slice(0, 5)}:00Z`);
  if (Number.isNaN(asUtc)) return Number.NaN;

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Pacific/Auckland",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(asUtc));

  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const nzWallClock = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );

  // nzWallClock - asUtc is the offset; take it off to get the real instant.
  return asUtc - (nzWallClock - asUtc);
}

/** "Hamurana Reserve · Thu 3 Dec · 6:30 am" */
export function sessionLabel(locationName: string, date: string, time: string) {
  return `${locationName} · ${formatDate(date)} · ${formatTime(time.slice(0, 5))}`;
}

export const HOUR_MS = 60 * 60 * 1000;
