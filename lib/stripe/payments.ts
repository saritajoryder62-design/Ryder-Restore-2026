import "server-only";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { CURRENCY, getStripe, siteUrl } from "@/lib/stripe/client";
import { PRICE_PER_SEAT, type Booking } from "@/lib/data";
import type { BookingRow } from "@/lib/supabase/types";
import { sendBookingConfirmed } from "@/lib/email/notify";

/**
 * Turning a Stripe payment into a confirmed booking.
 *
 * Two things call confirmPaidSession(): the webhook, and the success page the
 * guest lands on. Whichever arrives first wins and the other is a no-op, so a
 * guest is never left staring at an unconfirmed booking because a webhook was
 * slow, and a closed browser tab never loses a paid booking either.
 */

export function toBooking(row: BookingRow): Booking {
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

function firstRow(data: unknown): BookingRow | null {
  return (Array.isArray(data) ? data[0] : data) as BookingRow | null;
}

export function amountForSeats(seats: number) {
  return seats * PRICE_PER_SEAT * 100;
}

/** Creates the Checkout Session for a booking already held in Postgres. */
export async function createCheckoutSession(input: {
  booking: Booking;
  sessionLabel: string;
  locationName: string;
}) {
  const stripe = getStripe();
  const { booking } = input;
  const amount = amountForSeats(booking.seats);

  const params = new URLSearchParams({
    reference: booking.reference,
    email: booking.email,
  });

  const checkout = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: booking.email,
    client_reference_id: booking.reference,
    line_items: [
      {
        quantity: booking.seats,
        price_data: {
          currency: CURRENCY,
          unit_amount: PRICE_PER_SEAT * 100,
          product_data: {
            name: `Sauna session — ${input.locationName}`,
            description: input.sessionLabel,
          },
        },
      },
    ],
    // Carried back on the webhook, so the booking can be found without a lookup.
    metadata: { reference: booking.reference, sessionId: booking.sessionId },
    payment_intent_data: {
      metadata: { reference: booking.reference },
    },
    success_url: `${siteUrl()}/book/confirmed?${params.toString()}&checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteUrl()}/book?abandoned=${booking.reference}#booking`,
  });

  if (!checkout.url) throw new Error("Stripe did not return a checkout URL");

  // Record the id before redirecting, so the webhook can always match it back.
  const supabase = createAdminClient();
  const { error } = await supabase.rpc("attach_checkout", {
    p_reference: booking.reference,
    p_stripe_session_id: checkout.id,
    p_amount_cents: amount,
  });
  if (error) throw new Error(error.message);

  return { url: checkout.url, id: checkout.id };
}

/**
 * Confirms a booking against a paid Checkout Session. Safe to call repeatedly.
 * Returns null when the session is not paid, so callers can keep waiting.
 */
export async function confirmPaidSession(
  checkoutSessionId: string,
  known?: Stripe.Checkout.Session,
): Promise<{ booking: Booking; alreadyConfirmed: boolean } | null> {
  const stripe = getStripe();
  const checkout = known ?? (await stripe.checkout.sessions.retrieve(checkoutSessionId));

  if (checkout.payment_status !== "paid") return null;

  const paymentIntent =
    typeof checkout.payment_intent === "string"
      ? checkout.payment_intent
      : (checkout.payment_intent?.id ?? null);

  const supabase = createAdminClient();
  const { data, error } = await supabase.rpc("confirm_payment", {
    p_stripe_session_id: checkout.id,
    p_payment_intent: paymentIntent,
    p_amount_cents: checkout.amount_total ?? null,
  });

  if (error) throw new Error(error.message);

  const row = firstRow(data);
  if (!row) return null;

  // paid_at is only stamped by the update, so its absence means this call did
  // not do the confirming — someone got here first.
  const alreadyConfirmed = Boolean(row.paid_at && Date.now() - Date.parse(row.paid_at) > 10_000);

  return { booking: toBooking(row), alreadyConfirmed };
}

/**
 * Stamps confirmation_sent_at if nobody has yet. Only one caller can win: the
 * update matches a row only while the column is still empty, so the webhook
 * and the confirmed page can no longer both send.
 * Returns null if the column does not exist yet (migration not run).
 */
async function claimConfirmationEmail(reference: string): Promise<boolean | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("bookings")
    .update({ confirmation_sent_at: new Date().toISOString() })
    .eq("reference", reference)
    .is("confirmation_sent_at", null)
    .select("id")
    .maybeSingle();

  if (error) {
    console.warn("[mail] could not claim confirmation email (run confirmation_email.sql):", error.message);
    return null;
  }
  return Boolean(data);
}

/** Confirm, and send the confirmation emails exactly once. */
export async function confirmAndNotify(checkoutSessionId: string, known?: Stripe.Checkout.Session) {
  const result = await confirmPaidSession(checkoutSessionId, known);
  if (!result) return null;

  const claimed = await claimConfirmationEmail(result.booking.reference);
  // Before the migration, fall back to the old time-window check.
  const shouldSend = claimed ?? !result.alreadyConfirmed;
  if (shouldSend) await sendBookingConfirmed(result.booking);
  return result.booking;
}

/**
 * Refunds a paid booking. Returns false when there is nothing to refund, which
 * is the normal case for a booking made before payments were switched on.
 */
export async function refundBookingPayment(reference: string): Promise<boolean> {
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("bookings")
    .select("*")
    .eq("reference", reference.trim().toUpperCase())
    .single();

  if (error || !data) return false;

  const row = data as BookingRow & { stripe_payment_intent?: string | null };
  if (!row.stripe_payment_intent) return false;

  const stripe = getStripe();
  await stripe.refunds.create({ payment_intent: row.stripe_payment_intent });

  const { error: markError } = await supabase.rpc("mark_refunded", { p_reference: reference });
  if (markError) throw new Error(markError.message);

  return true;
}
