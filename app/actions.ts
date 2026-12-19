"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import {
  getBookingEvent,
  listBookingEvents,
  logBookingEvent,
  resolveRefund,
  type BookingEvent,
} from "@/lib/booking-events";
import { createClient } from "@/lib/supabase/server";
import {
  BOOKING_CUTOFF_MINUTES,
  SEATS_PER_SESSION,
  type Booking,
  type LocationId,
  type Session,
} from "@/lib/data";
import type { BookingRow, LocationRow, SessionRow } from "@/lib/supabase/types";
import { HOLD_MINUTES, siteUrl, stripeConfigured } from "@/lib/stripe/client";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import { bookingLookupAllowed, clientIp, withinLimit } from "@/lib/rate-limit";
import { sendMail } from "@/lib/email/mailer";
import { signInEmail } from "@/lib/email/templates";
import { createCheckoutSession, refundBookingPayment } from "@/lib/stripe/payments";
import { formatDate, formatTime, nzToday, slotPhase } from "@/lib/utils";
import {
  sendBookingCancelled,
  sendBookingConfirmed,
  sendBookingRescheduled,
} from "@/lib/email/notify";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function refreshRoster() {
  revalidatePath("/");
  revalidatePath("/book");
  revalidatePath("/admin");
  revalidatePath("/manage");
}

/** BookingRow (snake_case, from Postgres) -> Booking (what the UI holds). */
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
  };
}

/**
 * The RPCs return a single row; PostgREST sometimes wraps it in an array. "No
 * such booking" comes back as a row of nulls, which counts as no row here.
 */
function firstRow(data: unknown): BookingRow | null {
  const row = (Array.isArray(data) ? data[0] : data) as BookingRow | null;
  return row?.id ? row : null;
}

/** Turn the exceptions raised by book_seats() into something a guest can read. */
function bookingError(message: string) {
  if (message.includes("NOT_ENOUGH_SEATS")) {
    return "Those seats went while you were filling in the form. Pick another slot.";
  }
  if (message.includes("SESSION_CLOSED")) return "That session has been closed.";
  if (message.includes("SESSION_PAST")) return "That session has already run.";
  if (message.includes("SESSION_CUTOFF")) {
    return "Online bookings for that session have closed. Pick a later slot.";
  }
  if (message.includes("SESSION_NOT_FOUND")) return "That session is no longer on the roster.";
  // PGRST202 / PGRST205: the function or its tables are not in the database, so
  // the SQL for that feature has not been run against this project. Name the
  // right file — hold_seats ships in payments.sql, the rest in schema.sql.
  if (message.includes("hold_seats")) {
    return "Payments are not switched on yet. Run supabase/payments.sql in the Supabase SQL editor, then try again.";
  }
  if (message.includes("Could not find the function") || message.includes("schema cache")) {
    return "Bookings are not switched on yet. Run supabase/schema.sql and seed.sql, then try again.";
  }
  return "We could not save that booking. Try again in a moment.";
}

/**
 * Null when a guest may still book onto the session, otherwise the reason they
 * cannot. Online booking stops BOOKING_CUTOFF_MINUTES before the start, so a
 * 9 pm session takes its last booking at 8:44 pm. hold_seats() enforces the
 * same rule in Postgres (supabase/migrations/booking_cutoff.sql); this check gives the
 * guest a clear message, and covers a database that has not had that file run.
 */
async function cutoffError(
  supabase: Awaited<ReturnType<typeof createClient>>,
  sessionId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from("sessions")
    .select("date, start_time")
    .eq("id", sessionId)
    .maybeSingle();
  // Unknown sessions are left for the RPC to report as SESSION_NOT_FOUND.
  if (!data) return null;
  const row = data as Pick<SessionRow, "date" | "start_time">;
  const phase = slotPhase(row.date, String(row.start_time).slice(0, 5));
  if (phase === "started") return "That session has already started.";
  if (phase === "cutoff") {
    return `Online bookings close ${BOOKING_CUTOFF_MINUTES} minutes before the session starts. Pick a later slot.`;
  }
  return null;
}

/**
 * Holds the seats and hands back a Stripe Checkout URL for the browser to go
 * to. The booking exists as 'pending' from this moment, so the seats cannot be
 * sold twice while the guest is typing a card number — the hold lapses on its
 * own if they never finish.
 */
export async function startCheckout(input: {
  sessionId: string;
  name: string;
  email: string;
  phone: string;
  seats: number;
}): Promise<ActionResult<{ url: string; reference: string }>> {
  const name = input.name?.trim() ?? "";
  const email = input.email?.trim().toLowerCase() ?? "";
  const phone = input.phone?.trim() ?? "";
  const seats = Number(input.seats);

  if (name.length < 2) return { ok: false, error: "Tell us who the booking is for." };
  if (!EMAIL_RE.test(email)) return { ok: false, error: "We need a valid email for your receipt." };
  if (phone.replace(/\D/g, "").length < 8) return { ok: false, error: "Add a contact number." };
  if (!Number.isInteger(seats) || seats < 1 || seats > SEATS_PER_SESSION) {
    return { ok: false, error: "Choose between 1 and 8 seats." };
  }

  if (!stripeConfigured()) {
    return { ok: false, error: "Payments are not switched on yet. Try again shortly." };
  }

  const supabase = await createClient();

  const tooLate = await cutoffError(supabase, input.sessionId);
  if (tooLate) return { ok: false, error: tooLate };

  const { data, error } = await supabase.rpc("hold_seats", {
    p_session_id: input.sessionId,
    p_name: name,
    p_email: email,
    p_phone: phone,
    p_seats: seats,
    // Postgres sets the hold time itself and ignores this; kept for the signature.
    p_hold_minutes: HOLD_MINUTES,
  });

  if (error) {
    console.error("hold_seats failed:", error.code, error.message, error.details ?? "");
    return { ok: false, error: bookingError(error.message) };
  }

  const held = firstRow(data);
  if (!held) return { ok: false, error: "We could not hold those seats. Try again in a moment." };

  const booking = toBooking(held);

  // Labels for the Stripe line item, so the guest recognises what they are
  // paying for on Stripe's page.
  const { data: sessionRow } = await supabase
    .from("sessions")
    .select("*")
    .eq("id", booking.sessionId)
    .single();
  const { data: locationRow } = sessionRow
    ? await supabase
        .from("locations")
        .select("*")
        .eq("id", (sessionRow as SessionRow).location_id)
        .single()
    : { data: null };

  const row = sessionRow as SessionRow | null;
  const label = row
    ? `${formatDate(row.date, { long: true })}, ${formatTime(String(row.start_time).slice(0, 5))}`
    : "Sauna session";

  try {
    const checkout = await createCheckoutSession({
      booking,
      sessionLabel: label,
      locationName: (locationRow as LocationRow | null)?.name ?? "Ryder Restore",
    });

    refreshRoster();
    return { ok: true, data: { url: checkout.url, reference: booking.reference } };
  } catch (cause) {
    console.error("stripe checkout failed:", cause);
    return { ok: false, error: "We could not open the payment page. Try again in a moment." };
  }
}

/**
 * Direct booking with no payment — the admin path, not the website. Server
 * actions answer any direct POST, so the admin check lives here, and
 * book_seats() is called with the service role key because the public key may
 * no longer reach it (supabase/admin-panel.sql).
 */
export async function bookSeats(input: {
  sessionId: string;
  name: string;
  email: string;
  phone: string;
  seats: number;
}): Promise<ActionResult<Booking>> {
  if (!(await requireAdmin())) return { ok: false, error: "Sign in to add bookings." };
  if (!adminConfigured()) {
    return { ok: false, error: "Manual bookings need SUPABASE_SERVICE_ROLE_KEY in .env." };
  }

  const name = input.name?.trim() ?? "";
  const email = input.email?.trim().toLowerCase() ?? "";
  const phone = input.phone?.trim() ?? "";
  const seats = Number(input.seats);

  if (name.length < 2) return { ok: false, error: "Tell us who the booking is for." };
  if (!EMAIL_RE.test(email)) return { ok: false, error: "We need a valid email for your receipt." };
  if (phone.replace(/\D/g, "").length < 8) return { ok: false, error: "Add a contact number." };
  if (!Number.isInteger(seats) || seats < 1 || seats > SEATS_PER_SESSION) {
    return { ok: false, error: "Choose between 1 and 8 seats." };
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase.rpc("book_seats", {
    p_session_id: input.sessionId,
    p_name: name,
    p_email: email,
    p_phone: phone,
    p_seats: seats,
  });

  if (error) {
    // The guest gets a tidy sentence; the server log gets the real reason, so a
    // failed booking is never silent on both ends at once.
    console.error("book_seats failed:", error.code, error.message, error.details ?? "");
    return { ok: false, error: bookingError(error.message) };
  }

  const row = firstRow(data);
  if (!row) {
    console.error("book_seats returned no row for session", input.sessionId);
    return { ok: false, error: "We could not save that booking. Try again in a moment." };
  }

  const booking = toBooking(row);

  // The seat is already reserved, so mail failures are logged, never surfaced.
  await sendBookingConfirmed(booking);
  refreshRoster();

  return { ok: true, data: booking };
}

// ------------------------------------------------------- guest self-service
// A reference plus the email it was booked with is the only key a guest holds.
// Both are checked inside the security-definer functions, not here. Those
// functions answer only the service role key, so the public key cannot be used
// to guess references around the limits below.

const MANAGE_OFF = "Booking management is not switched on yet.";
const TOO_MANY_TRIES = "Too many tries. Wait an hour, then try again, or contact us.";

/** Shared wording for the manage-booking functions. */
function manageError(message: string) {
  if (message.includes("TOO_MANY_TRIES")) return TOO_MANY_TRIES;
  if (message.includes("BOOKING_NOT_FOUND")) {
    return "No booking matches that reference and email.";
  }
  if (message.includes("ALREADY_CANCELLED")) return "That booking is already cancelled.";
  if (message.includes("ALREADY_REFUNDED")) return "That booking has been refunded already.";
  if (message.includes("NOT_CONFIRMED")) return "That booking is no longer active.";
  if (message.includes("SAME_SESSION")) return "That is the session you are already on.";
  if (message.includes("NOT_ENOUGH_SEATS")) {
    return "Not enough seats left on that session. Pick another slot.";
  }
  if (message.includes("SESSION_CLOSED")) return "That session has been closed.";
  if (message.includes("SESSION_PAST")) return "That session has already run.";
  if (message.includes("SESSION_NOT_FOUND")) return "That session is no longer on the roster.";
  if (message.includes("Could not find the function") || message.includes("schema cache")) {
    return "Booking management is not switched on yet. Run supabase/schema.sql, then try again.";
  }
  return "We could not change that booking. Try again in a moment.";
}

function credentials(reference: string, email: string) {
  return { reference: reference?.trim().toUpperCase() ?? "", email: email?.trim().toLowerCase() ?? "" };
}

/** Look a booking up so the guest can see it before changing anything. */
export async function findBooking(
  reference: string,
  email: string,
): Promise<ActionResult<Booking>> {
  const input = credentials(reference, email);
  if (!input.reference) return { ok: false, error: "Enter your booking reference." };
  if (!EMAIL_RE.test(input.email)) return { ok: false, error: "Enter the email you booked with." };
  if (!adminConfigured()) return { ok: false, error: MANAGE_OFF };
  if (!(await bookingLookupAllowed())) return { ok: false, error: TOO_MANY_TRIES };

  const { data, error } = await createAdminClient().rpc("find_booking", {
    p_reference: input.reference,
    p_email: input.email,
  });

  if (error) {
    console.error("find_booking failed:", error.code, error.message);
    return { ok: false, error: manageError(error.message) };
  }

  const row = firstRow(data);
  if (!row) return { ok: false, error: "No booking matches that reference and email." };

  return { ok: true, data: toBooking(row) };
}

export async function cancelBooking(
  reference: string,
  email: string,
): Promise<ActionResult<Booking>> {
  const input = credentials(reference, email);
  if (!input.reference) return { ok: false, error: "Enter your booking reference." };
  if (!EMAIL_RE.test(input.email)) return { ok: false, error: "Enter the email you booked with." };
  if (!adminConfigured()) return { ok: false, error: MANAGE_OFF };
  if (!(await bookingLookupAllowed())) return { ok: false, error: TOO_MANY_TRIES };

  const { data, error } = await createAdminClient().rpc("cancel_booking", {
    p_reference: input.reference,
    p_email: input.email,
  });

  if (error) {
    console.error("cancel_booking failed:", error.code, error.message);
    return { ok: false, error: manageError(error.message) };
  }

  const row = firstRow(data);
  if (!row) return { ok: false, error: "No booking matches that reference and email." };

  const booking = toBooking(row);

  // Refund only outside the 24-hour window. Inside it the seat is released but
  // the money stays, and the owner's cancellation email is the prompt to decide
  // whether to give it back anyway.
  let refunded = false;
  if (await isMoreThanADayAway(booking.sessionId)) {
    try {
      refunded = await refundBookingPayment(booking.reference);
    } catch (cause) {
      // The cancellation itself already succeeded; a refund that fails is a
      // money problem for a human to sort out, not a reason to fail the action.
      console.error("refund failed for", booking.reference, cause);
    }
  }

  // Emails go out after the guest sees the result, so a slow mail server
  // never leaves the button stuck on "Cancelling…".
  after(async () => {
    await logBookingEvent({ reference: booking.reference, kind: "cancelled", actor: "guest", fromSessionId: booking.sessionId, refunded });
    await sendBookingCancelled(booking, { refunded });
  });
  refreshRoster();

  // The row above was read before the refund; show the guest where it ended up.
  return { ok: true, data: refunded ? { ...booking, status: "refunded" } : booking };
}

/** True when the session starts more than 24 hours from now. */
async function isMoreThanADayAway(sessionId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("sessions")
    .select("date, start_time")
    .eq("id", sessionId)
    .single();

  if (!data) return false;

  const row = data as Pick<SessionRow, "date" | "start_time">;
  // Sessions are scheduled in New Zealand time; +12:00 is close enough for a
  // cutoff measured in whole hours, and errs towards refunding.
  const startsAt = Date.parse(`${row.date}T${String(row.start_time).slice(0, 8)}+12:00`);
  if (Number.isNaN(startsAt)) return false;

  return startsAt - Date.now() > 24 * 60 * 60 * 1000;
}

export async function rescheduleBooking(
  reference: string,
  email: string,
  newSessionId: string,
): Promise<ActionResult<Booking>> {
  const input = credentials(reference, email);
  if (!input.reference) return { ok: false, error: "Enter your booking reference." };
  if (!EMAIL_RE.test(input.email)) return { ok: false, error: "Enter the email you booked with." };
  if (!newSessionId) return { ok: false, error: "Pick the session you want to move to." };

  const supabase = await createClient();

  // Captured before the move, so the emails can name the slot being left.
  const previous = await findBooking(input.reference, input.email);
  if (!previous.ok) return previous;

  const tooLate = await cutoffError(supabase, newSessionId);
  if (tooLate) return { ok: false, error: tooLate };

  const { data, error } = await createAdminClient().rpc("reschedule_booking", {
    p_reference: input.reference,
    p_email: input.email,
    p_new_session_id: newSessionId,
  });

  if (error) {
    console.error("reschedule_booking failed:", error.code, error.message);
    return { ok: false, error: manageError(error.message) };
  }

  const row = firstRow(data);
  if (!row) return { ok: false, error: "No booking matches that reference and email." };

  const booking = toBooking(row);
  // Sent after the response, as for cancellations.
  after(async () => {
    await logBookingEvent({ reference: booking.reference, kind: "moved", actor: "guest", fromSessionId: previous.data.sessionId, toSessionId: booking.sessionId });
    await sendBookingRescheduled(booking, previous.data.sessionId);
  });
  refreshRoster();

  return { ok: true, data: booking };
}

/**
 * Admin-only below. Guests can sign in too now, so being signed in is not
 * enough: the account must be on the admins list. This matters most for
 * refunds, which move money with the service role key and so get no help
 * from RLS.
 */
async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: isAdmin } = await supabase.rpc("is_admin");
  return isAdmin === true ? supabase : null;
}

/** A confirmed booking by row id, read as the signed-in admin. */
async function activeBooking(
  supabase: NonNullable<Awaited<ReturnType<typeof requireAdmin>>>,
  bookingId: string,
): Promise<ActionResult<BookingRow>> {
  const { data, error } = await supabase.from("bookings").select("*").eq("id", bookingId).single();
  if (error || !data) return { ok: false, error: "That booking is no longer on the roster." };

  const row = data as BookingRow;
  if (row.status !== "confirmed") return { ok: false, error: "That booking is no longer active." };
  return { ok: true, data: row };
}

/**
 * For admin changes, after requireAdmin(). Forgets any wrong guesses at the
 * guest's email first, so a stranger's tries cannot block the owner.
 */
async function adminBookingClient(email: string) {
  const admin = createAdminClient();
  const { error } = await admin.rpc("clear_booking_tries", { p_email: email });
  if (error) console.warn("clear_booking_tries failed:", error.message);
  return admin;
}

/**
 * Cancels from the dashboard. Unlike a guest cancelling, there is no 24-hour
 * rule: the admin says whether the money goes back. Reuses the guest's
 * cancel_booking() with the booking's own reference and email, so both paths
 * share one set of checks.
 */
export async function cancelBookingAsAdmin(
  bookingId: string,
  options: { refund: boolean; notify: boolean },
): Promise<ActionResult<null>> {
  const supabase = await requireAdmin();
  if (!supabase) return { ok: false, error: "Sign in to change bookings." };
  if (!adminConfigured()) return { ok: false, error: MANAGE_OFF };

  const found = await activeBooking(supabase, bookingId);
  if (!found.ok) return found;
  const row = found.data;

  // Money first: if Stripe says no, the booking is left exactly as it was.
  let refunded = false;
  if (options.refund && row.stripe_payment_intent && stripeConfigured()) {
    try {
      // mark_refunded sets the status, so no cancel_booking() call is needed after.
      refunded = await refundBookingPayment(row.reference);
    } catch (cause) {
      console.error("stripe refund failed for", row.reference, cause);
      return {
        ok: false,
        error: "Stripe refused that refund, so nothing was changed. Check the Stripe dashboard.",
      };
    }
  }

  if (!refunded) {
    const admin = await adminBookingClient(row.email);
    const { error } = await admin.rpc("cancel_booking", {
      p_reference: row.reference,
      p_email: row.email,
    });
    if (error) {
      console.error("admin cancel_booking failed:", error.code, error.message);
      return { ok: false, error: manageError(error.message) };
    }
  }

  after(async () => {
    await logBookingEvent({ reference: row.reference, kind: "cancelled", actor: "admin", fromSessionId: row.session_id, refunded });
    if (options.notify) await sendBookingCancelled(toBooking(row), { refunded, byUs: true });
  });
  refreshRoster();
  return { ok: true, data: null };
}

/** Moves a booking to another session. The payment stays as it is. */
export async function moveBookingAsAdmin(
  bookingId: string,
  newSessionId: string,
  options: { notify: boolean },
): Promise<ActionResult<null>> {
  const supabase = await requireAdmin();
  if (!supabase) return { ok: false, error: "Sign in to change bookings." };
  if (!adminConfigured()) return { ok: false, error: MANAGE_OFF };
  if (!newSessionId) return { ok: false, error: "Pick the session to move them to." };

  const found = await activeBooking(supabase, bookingId);
  if (!found.ok) return found;
  const row = found.data;

  const admin = await adminBookingClient(row.email);
  const { data, error } = await admin.rpc("reschedule_booking", {
    p_reference: row.reference,
    p_email: row.email,
    p_new_session_id: newSessionId,
  });

  if (error) {
    console.error("admin reschedule_booking failed:", error.code, error.message);
    return { ok: false, error: manageError(error.message) };
  }

  const moved = firstRow(data);
  if (!moved) return { ok: false, error: "We could not move that booking. Try again in a moment." };

  after(async () => {
    await logBookingEvent({ reference: row.reference, kind: "moved", actor: "admin", fromSessionId: row.session_id, toSessionId: moved.session_id });
    if (options.notify) await sendBookingRescheduled(toBooking(moved), row.session_id, { byUs: true });
  });
  refreshRoster();
  return { ok: true, data: null };
}

/** The dashboard's "Booking changes" panel. Null until booking_events.sql is run. */
export async function listBookingChanges(): Promise<ActionResult<BookingEvent[] | null>> {
  if (!(await requireAdmin())) return { ok: false, error: "Sign in to see booking changes." };
  return { ok: true, data: await listBookingEvents() };
}

/** Refund a guest who cancelled, from the changes panel. */
export async function refundBookingChange(eventId: string): Promise<ActionResult<null>> {
  if (!(await requireAdmin())) return { ok: false, error: "Sign in to refund bookings." };
  if (!stripeConfigured()) return { ok: false, error: "Stripe is not set up on the server." };

  const event = await getBookingEvent(eventId);
  if (!event || !event.refund_pending) return { ok: false, error: "That refund has already been decided." };

  try {
    const refunded = await refundBookingPayment(event.reference);
    if (!refunded) return { ok: false, error: "No card payment was found for that booking." };
  } catch (cause) {
    console.error("stripe refund failed for", event.reference, cause);
    return { ok: false, error: "Stripe refused that refund. Check the Stripe dashboard." };
  }

  await resolveRefund(eventId, "refunded");
  refreshRoster();
  return { ok: true, data: null };
}

/** Keep the payment (a late cancellation), and clear it from the to-decide list. */
export async function keepBookingPayment(eventId: string): Promise<ActionResult<null>> {
  if (!(await requireAdmin())) return { ok: false, error: "Sign in to change bookings." };
  try {
    await resolveRefund(eventId, "kept");
  } catch {
    return { ok: false, error: "Could not save that. Try again in a moment." };
  }
  return { ok: true, data: null };
}

export async function setSessionStatus(
  sessionId: string,
  status: Session["status"],
): Promise<ActionResult<null>> {
  if (status !== "open" && status !== "closed") {
    return { ok: false, error: "Unknown session status." };
  }

  const supabase = await requireAdmin();
  if (!supabase) return { ok: false, error: "Sign in to change the roster." };

  const { error } = await supabase.from("sessions").update({ status }).eq("id", sessionId);
  if (error) return { ok: false, error: error.message };
  refreshRoster();
  return { ok: true, data: null };
}

export async function createSession(input: {
  locationId: LocationId;
  date: string;
  start: string;
}): Promise<ActionResult<Session>> {
  if (!DATE_RE.test(input.date)) return { ok: false, error: "Use a YYYY-MM-DD date." };
  if (!TIME_RE.test(input.start)) return { ok: false, error: "Use a 24-hour HH:MM start time." };

  const supabase = await requireAdmin();
  if (!supabase) return { ok: false, error: "Sign in to add sessions." };

  const id = `${input.locationId}-${input.date}-${input.start.replace(":", "")}`;
  const { data, error } = await supabase
    .from("sessions")
    .insert({
      id,
      location_id: input.locationId,
      date: input.date,
      start_time: input.start,
      capacity: SEATS_PER_SESSION,
      status: "open",
    })
    .select()
    .single();

  if (error) {
    // 23505 is the unique violation on (location_id, date, start_time).
    if (error.code === "23505") return { ok: false, error: "That slot is already on the roster." };
    return { ok: false, error: error.message };
  }

  refreshRoster();
  return {
    ok: true,
    data: {
      id: data.id,
      locationId: data.location_id,
      date: data.date,
      start: String(data.start_time).slice(0, 5),
      capacity: data.capacity,
      status: data.status,
    },
  };
}

/**
 * Opens a whole day at one location in one go: the usual evening slots plus
 * any extras the admin added. Slots already on the roster are left alone and
 * counted as skipped, so pressing it twice never errors or doubles up.
 */
export async function openDay(input: {
  locationId: LocationId;
  date: string;
  starts: string[];
}): Promise<ActionResult<{ added: string[]; skipped: string[] }>> {
  if (!DATE_RE.test(input.date)) return { ok: false, error: "Use a YYYY-MM-DD date." };
  if (input.date < nzToday()) return { ok: false, error: "That day has already gone." };

  const starts = [...new Set(input.starts)].sort();
  if (starts.length === 0) return { ok: false, error: "Pick at least one session time." };
  if (starts.length > 24) return { ok: false, error: "That is too many sessions for one day." };
  if (!starts.every((start) => TIME_RE.test(start))) {
    return { ok: false, error: "Use 24-hour HH:MM start times." };
  }

  const supabase = await requireAdmin();
  if (!supabase) return { ok: false, error: "Sign in to add sessions." };

  const rows = starts.map((start) => ({
    id: `${input.locationId}-${input.date}-${start.replace(":", "")}`,
    location_id: input.locationId,
    date: input.date,
    start_time: start,
    capacity: SEATS_PER_SESSION,
    status: "open" as const,
  }));

  // ignoreDuplicates skips slots already on the roster; only new rows come back.
  const { data, error } = await supabase
    .from("sessions")
    .upsert(rows, { onConflict: "location_id,date,start_time", ignoreDuplicates: true })
    .select("start_time");

  if (error) return { ok: false, error: error.message };

  const added = (data ?? []).map((row) => String(row.start_time).slice(0, 5)).sort();
  const skipped = starts.filter((start) => !added.includes(start));
  refreshRoster();
  return { ok: true, data: { added, skipped } };
}

export async function signIn(email: string, password: string): Promise<ActionResult<null>> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  // Deliberately vague: never confirm which half of the pair was wrong.
  if (error) return { ok: false, error: "Those details did not match an admin account." };
  revalidatePath("/admin");
  return { ok: true, data: null };
}

export async function signOut(): Promise<ActionResult<null>> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/admin");
  revalidatePath("/account");
  return { ok: true, data: null };
}

// ------------------------------------------------------------ guest sign-in
// Guests sign in with a link emailed through our own mailer, not Supabase's,
// so it works with sign-ups switched off and arrives from the same address as
// their booking emails. A link is only sent to an address that has booked, and
// the reply is the same either way, so the form never reveals who is a guest.

/** Same wording whether or not a link went out. */
const LINK_SENT = "If that email has a booking with us, a sign-in link is on its way.";
const LINK_FAILED = "We could not send a link just now. Try again in a moment.";

/** Sign-in links allowed in each window, per email address and per IP address. */
const LINK_WINDOW_SECONDS = 15 * 60;
const LINKS_PER_EMAIL = 3;
const LINKS_PER_IP = 10;

export async function requestSignInLink(rawEmail: string): Promise<ActionResult<string>> {
  const email = rawEmail?.trim().toLowerCase() ?? "";
  if (!EMAIL_RE.test(email)) return { ok: false, error: "Enter the email you booked with." };
  if (!adminConfigured()) return { ok: false, error: "Sign-in is not switched on yet." };

  // Counted for every address, booked or not, and a blocked request gets the
  // usual reply, so neither the limit nor the wording reveals who is a guest.
  for (const [key, limit] of [
    [`signin:ip:${await clientIp()}`, LINKS_PER_IP],
    [`signin:email:${email}`, LINKS_PER_EMAIL],
  ] as const) {
    const allowed = await withinLimit(key, limit, LINK_WINDOW_SECONDS);
    // Not counted means not limited, so no link goes out.
    if (allowed === null) return { ok: false, error: LINK_FAILED };
    if (!allowed) return { ok: true, data: LINK_SENT };
  }

  const admin = createAdminClient();

  const { count, error: countError } = await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("email", email);

  if (countError) {
    console.error("sign-in booking lookup failed:", countError.message);
    return { ok: false, error: LINK_FAILED };
  }
  if (!count) return { ok: true, data: LINK_SENT };

  // Accounts are made on first sign-in. The admin API ignores the sign-up
  // switch, and an "already exists" error just means they have signed in before.
  await admin.auth.admin.createUser({ email, email_confirm: true });

  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties?.hashed_token) {
    console.error("generateLink failed:", error?.message);
    return { ok: false, error: LINK_FAILED };
  }

  const params = new URLSearchParams({ token_hash: data.properties.hashed_token, next: "/account" });
  const link = `${siteUrl()}/auth/confirm?${params.toString()}`;

  const sent = await sendMail({ to: email, ...signInEmail(link) });
  if (!sent.ok) {
    console.error("sign-in email failed:", sent.error);
    // Lets the flow be tested locally while the mailer is down. Never in production.
    if (process.env.NODE_ENV !== "production") console.log("[dev] sign-in link:", link);
  }

  return { ok: true, data: LINK_SENT };
}
