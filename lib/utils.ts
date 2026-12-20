import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { BOOKING_CUTOFF_MINUTES } from "@/lib/data";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Where to go after admin sign-in. Only dashboard pages count: "//other.site"
 * starts with a slash too, but the browser reads it as another website.
 */
export function adminReturnPath(next: string | null) {
  return next && /^\/admin(?:[/?#]|$)/.test(next) ? next : "/admin";
}

/** "2026-09-08" -> "Tue 8 Sep" (parsed as a plain date, no timezone drift). */
export function formatDate(iso: string, opts?: { long?: boolean }) {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toLocaleDateString("en-NZ", {
    weekday: opts?.long ? "long" : "short",
    day: "numeric",
    month: opts?.long ? "long" : "short",
    timeZone: "UTC",
  });
}

/** "2026-09-08" -> "Tue" */
export function weekday(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-NZ", {
    weekday: "short",
    timeZone: "UTC",
  });
}

/** "2026-09-08" -> "8" */
export function dayOfMonth(iso: string) {
  return String(Number(iso.split("-")[2]));
}

/** "06:00" -> "6:00 am" */
export function formatTime(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** "06:00" -> "7:00 am" (sessions run one hour) */
export function endTime(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return formatTime(`${String((h + 1) % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
}

export function formatPrice(amount: number) {
  return `$${amount.toFixed(0)}`;
}

/**
 * Today's date in New Zealand as "YYYY-MM-DD". Pinned to Pacific/Auckland so
 * the server (UTC on Vercel) and the browser agree on what "today" is.
 */
export function nzToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Pacific/Auckland",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * "2026-12-03" + "06:30:00" in Pacific/Auckland -> epoch milliseconds. Asks
 * Intl for the real offset on that day, so it is right on both sides of
 * daylight saving (+12:00 in winter, +13:00 in summer), wherever the code runs
 * (a browser abroad, or the server on UTC).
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

/**
 * Where a session is in its day:
 * - "open": still bookable online.
 * - "cutoff": inside the last BOOKING_CUTOFF_MINUTES before the start, so
 *   online booking has stopped (a 9 pm session stops taking bookings at 8:45 pm).
 * - "started": the start time has passed.
 */
export type SlotPhase = "open" | "cutoff" | "started";

export function slotPhase(date: string, hhmm: string, now: number = Date.now()): SlotPhase {
  const startsAt = nzStartsAt(date, hhmm);
  if (now >= startsAt) return "started";
  if (now >= startsAt - BOOKING_CUTOFF_MINUTES * 60000) return "cutoff";
  return "open";
}

/** "2026-10-07" + 3 -> "2026-10-10", in plain calendar days. */
export function addDays(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 1 = Monday … 7 = Sunday, for laying out a week grid. */
export function isoWeekday(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
}
