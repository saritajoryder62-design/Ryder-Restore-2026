import "server-only";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/supabase/env";
import {
  LOCATIONS,
  SEED_BOOKINGS,
  SEED_SESSIONS,
  type Booking,
  type SaunaLocation,
  type Session,
} from "@/lib/data";
import type { AvailabilityRow, BookingRow, LocationRow } from "@/lib/supabase/types";
import { nzToday } from "@/lib/utils";

export interface Roster {
  locations: SaunaLocation[];
  sessions: Session[];
  /** Confirmed seats per session id — public, and safe to send to the browser. */
  seatsTaken: Record<string, number>;
  /** False when no Supabase credentials are set — the seed roster is standing in. */
  configured: boolean;
}

/** Keeps the site renderable before Supabase is wired up, and during a build. */
function seedRoster(): Roster {
  const seatsTaken: Record<string, number> = {};
  for (const booking of SEED_BOOKINGS) {
    if (booking.status !== "confirmed") continue;
    seatsTaken[booking.sessionId] = (seatsTaken[booking.sessionId] ?? 0) + booking.seats;
  }
  return {
    locations: LOCATIONS,
    sessions: SEED_SESSIONS,
    seatsTaken,
    configured: false,
  };
}

/** "06:00:00" -> "06:00" */
function toHHMM(time: string) {
  return time.slice(0, 5);
}

function toSession(row: AvailabilityRow): Session {
  return {
    id: row.session_id,
    locationId: row.location_id as Session["locationId"],
    date: row.date,
    start: toHHMM(row.start_time),
    capacity: row.capacity,
    status: row.status,
  };
}

function toBooking(row: BookingRow): Booking {
  return {
    id: row.id,
    sessionId: row.session_id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    seats: row.seats,
    status: row.status,
    reference: row.reference,
    paidOnline: Boolean(row.stripe_payment_intent),
    holdExpiresAt: row.expires_at ?? null,
  };
}

function toLocation(row: LocationRow, sessions: Session[]): SaunaLocation {
  // Only today onwards: the footer's "Next:" date and the home page's
  // "All N dates" count read these, and a past day is never "next".
  const today = nzToday();
  const mine = sessions.filter((s) => s.locationId === row.id && s.date >= today);
  return {
    id: row.id as SaunaLocation["id"],
    name: row.name,
    region: row.region,
    meetPoint: row.meet_point,
    blurb: row.blurb,
    image: row.image,
    // Dates and slots are derived from the roster, so adding a session in the
    // dashboard is all it takes for a new date to appear on the booking form.
    dates: [...new Set(mine.map((s) => s.date))].sort(),
    slots: [...new Set(mine.map((s) => s.start))].sort(),
  };
}

/**
 * One round trip for the public roster every page renders. No customer data:
 * the root layout calls this, so whatever it returns reaches every page.
 */
export async function getRoster(): Promise<Roster> {
  if (!supabaseConfigured()) return seedRoster();

  const supabase = await createClient();

  const [locationsResult, availabilityResult] = await Promise.all([
    supabase.from("locations").select("*").order("sort_order"),
    supabase
      .from("session_availability")
      .select("*")
      .order("date")
      .order("start_time"),
  ]);

  // Credentials are set but the tables are not there yet — schema.sql has not
  // been run. Show the seed roster rather than a runtime error page, the same
  // as when Supabase is not configured at all.
  if (locationsResult.error || availabilityResult.error) {
    console.warn(
      "Supabase roster query failed, falling back to seed data:",
      (locationsResult.error ?? availabilityResult.error)?.message,
    );
    return seedRoster();
  }

  const availability = (availabilityResult.data ?? []) as AvailabilityRow[];
  const sessions = availability.map(toSession);

  const seatsTaken: Record<string, number> = {};
  for (const row of availability) seatsTaken[row.session_id] = row.seats_taken;

  return {
    locations: ((locationsResult.data ?? []) as LocationRow[]).map((row) =>
      toLocation(row, sessions),
    ),
    sessions,
    seatsTaken,
    configured: true,
  };
}

/**
 * Customer rows, for the pages that show them. RLS decides what comes back:
 * every booking for an admin, their own for a signed-in guest, none for
 * anyone else — nothing is filtered here.
 */
export async function getBookings(): Promise<Booking[]> {
  if (!supabaseConfigured()) return SEED_BOOKINGS;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("bookings")
    .select("*")
    .order("created_at", { ascending: false });

  // RLS answers visitors with no rows, not an error, so an error here means
  // the bookings table itself is missing. Show nothing rather than crash.
  if (error) return [];
  // The daily health check's test bookings (supabase/migrations/agent_pipeline.sql)
  // are not customers. Filtered here rather than in the query, so this still
  // works on a database where the is_synthetic column has not been added yet.
  return ((data ?? []) as BookingRow[]).filter((row) => !row.is_synthetic).map(toBooking);
}
