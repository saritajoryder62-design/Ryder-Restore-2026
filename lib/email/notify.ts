import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Booking, SaunaLocation, Session } from "@/lib/data";
import type { LocationRow, SessionRow } from "@/lib/supabase/types";
import { mailerConfigured, ownerEmail, sendMail } from "@/lib/email/mailer";
import {
  guestCancellation,
  guestConfirmation,
  guestReschedule,
  ownerCancellation,
  ownerNewBooking,
  ownerReschedule,
  type BookingEmailContext,
  type Email,
  type RescheduleEmailContext,
} from "@/lib/email/templates";

/**
 * Booking mail. Everything here is fire-and-forget by design: the seat is
 * already in Postgres by the time these run, so a mail failure is logged and
 * swallowed rather than shown to a guest who has, in fact, booked.
 */

/** Session and location as the templates want them, fetched by session id. */
async function context(sessionId: string) {
  const supabase = await createClient();

  const { data: sessionRow, error: sessionError } = await supabase
    .from("sessions")
    .select("*")
    .eq("id", sessionId)
    .single();

  if (sessionError || !sessionRow) return null;

  const row = sessionRow as SessionRow;
  const { data: locationRow, error: locationError } = await supabase
    .from("locations")
    .select("*")
    .eq("id", row.location_id)
    .single();

  if (locationError || !locationRow) return null;

  const location = locationRow as LocationRow;

  const session: Session = {
    id: row.id,
    locationId: row.location_id as Session["locationId"],
    date: row.date,
    start: String(row.start_time).slice(0, 5),
    capacity: row.capacity,
    status: row.status,
  };

  const saunaLocation: SaunaLocation = {
    id: location.id as SaunaLocation["id"],
    name: location.name,
    region: location.region,
    meetPoint: location.meet_point,
    blurb: location.blurb,
    image: location.image,
    dates: [],
    slots: [],
  };

  return { session, location: saunaLocation };
}

async function deliver(label: string, to: string, email: Email, replyTo?: string) {
  const result = await sendMail({ to, ...email, replyTo });
  if (!result.ok) console.error(`[mail] ${label} to ${to} failed:`, result.error);
  return result;
}

type Kind = "booked" | "cancelled";

interface Options {
  /** Cancellations only: whether the card payment was refunded. */
  refunded?: boolean;
  /**
   * Done from the admin dashboard. The guest's email is worded for that, and
   * the owner gets no copy because they made the change themselves.
   */
  byUs?: boolean;
}

/** Guest confirmation plus the owner's copy. */
async function both(booking: Booking, kind: Kind, options: Options = {}) {
  if (!mailerConfigured()) {
    console.warn("[mail] no transport configured — skipping", kind, booking.reference);
    return;
  }

  const resolved = await context(booking.sessionId);
  if (!resolved) {
    console.error("[mail] could not resolve session for", booking.reference);
    return;
  }

  const ctx: BookingEmailContext = { booking, ...resolved };
  const owner = options.byUs ? "" : ownerEmail();

  const guestMail =
    kind === "booked"
      ? guestConfirmation(ctx)
      : guestCancellation(ctx, options.refunded, options.byUs);
  const ownerMail =
    kind === "booked" ? ownerNewBooking(ctx) : ownerCancellation(ctx, options.refunded);

  await Promise.all([
    deliver(`guest ${kind}`, booking.email, guestMail),
    // Replying to the notification reaches the guest directly.
    owner ? deliver(`owner ${kind}`, owner, ownerMail, booking.email) : Promise.resolve(),
  ]);
}

export async function sendBookingConfirmed(booking: Booking) {
  await both(booking, "booked");
}

export async function sendBookingCancelled(booking: Booking, options: Options = {}) {
  await both(booking, "cancelled", options);
}

export async function sendBookingRescheduled(
  booking: Booking,
  previousSessionId: string,
  options: Pick<Options, "byUs"> = {},
) {
  if (!mailerConfigured()) {
    console.warn("[mail] no transport configured — skipping reschedule", booking.reference);
    return;
  }

  const [resolved, previous] = await Promise.all([
    context(booking.sessionId),
    context(previousSessionId),
  ]);

  if (!resolved || !previous) {
    console.error("[mail] could not resolve sessions for reschedule", booking.reference);
    return;
  }

  const ctx: RescheduleEmailContext = { booking, ...resolved, previous };
  const owner = options.byUs ? "" : ownerEmail();

  await Promise.all([
    deliver("guest reschedule", booking.email, guestReschedule(ctx)),
    owner
      ? deliver("owner reschedule", owner, ownerReschedule(ctx), booking.email)
      : Promise.resolve(),
  ]);
}
