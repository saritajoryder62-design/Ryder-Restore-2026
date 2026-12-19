import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Try limits, counted in Postgres (supabase/migrations/security_2_rate_limit_functions.sql)
 * so they hold across every server instance and restart.
 */

/** The visitor's address. Vercel sets these headers itself, so they cannot be faked there. */
export async function clientIp() {
  const list = await headers();
  return (
    list.get("x-real-ip")?.trim() ||
    list.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** Counts one try. False means over the limit; null means the count could not be made. */
export async function withinLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean | null> {
  const { data, error } = await createAdminClient().rpc("take_rate_limit", {
    p_key: key,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error || typeof data !== "boolean") {
    console.error("rate limit check failed:", error?.message ?? "unexpected reply");
    return null;
  }
  return data;
}

/**
 * Booking lookups from one address: 30 in 15 minutes. This stops one visitor
 * trying many emails; find_booking() separately limits tries per email. Because
 * that second limit exists, a failed count here lets the guest through.
 */
export async function bookingLookupAllowed() {
  return (await withinLimit(`manage:ip:${await clientIp()}`, 30, 15 * 60)) !== false;
}
