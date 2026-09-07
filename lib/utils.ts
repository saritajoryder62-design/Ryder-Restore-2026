import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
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
