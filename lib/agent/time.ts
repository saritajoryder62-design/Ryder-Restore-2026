import { formatDate, formatTime } from "@/lib/utils";

// Session times are stored as New Zealand wall-clock date + time //

// Lives in lib/utils so the booking form can use it in the browser too.
export { nzStartsAt } from "@/lib/utils";

/** "Hamurana Reserve · Thu 3 Dec · 6:30 am" */
export function sessionLabel(locationName: string, date: string, time: string) {
  return `${locationName} · ${formatDate(date)} · ${formatTime(time.slice(0, 5))}`;
}

export const HOUR_MS = 60 * 60 * 1000;
