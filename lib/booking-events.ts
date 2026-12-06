import "server-only";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import type { BookingRow } from "@/lib/supabase/types";

// Booking changes log //
// Every cancellation and move, by a guest or from the dashboard, gets a row.
// Logging is best-effort: a change that saved must never fail because the log
// could not be written.

export interface BookingEvent {
  id: string;
  reference: string;
  guestName: string;
  seats: number;
  kind: "cancelled" | "moved";
  actor: "guest" | "admin";
  fromSessionId: string | null;
  toSessionId: string | null;
  amountCents: number | null;
  refunded: boolean;
  refundPending: boolean;
  resolution: "refunded" | "kept" | null;
  createdAt: string;
}

export async function logBookingEvent(input: {
  reference: string;
  kind: BookingEvent["kind"];
  actor: BookingEvent["actor"];
  fromSessionId?: string | null;
  toSessionId?: string | null;
  refunded?: boolean;
}) {
  if (!adminConfigured()) return;
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("bookings")
      .select("id, name, seats, amount_cents, stripe_payment_intent, paid_at")
      .eq("reference", input.reference)
      .maybeSingle();
    const row = data as Pick<
      BookingRow,
      "id" | "name" | "seats" | "amount_cents" | "stripe_payment_intent" | "paid_at"
    > | null;
    if (!row) return;

    const refunded = input.refunded ?? false;
    const paid = Boolean(row.stripe_payment_intent && row.paid_at);
    // Guests cancelling inside 24 hours keep no automatic refund; the owner
    // decides. A refund that failed outside 24 hours lands here too.
    const refundPending = input.kind === "cancelled" && input.actor === "guest" && paid && !refunded;

    const { error } = await admin.from("booking_events").insert({
      booking_id: row.id,
      reference: input.reference,
      guest_name: row.name,
      seats: row.seats,
      kind: input.kind,
      actor: input.actor,
      from_session_id: input.fromSessionId ?? null,
      to_session_id: input.toSessionId ?? null,
      amount_cents: row.amount_cents ?? null,
      refunded,
      refund_pending: refundPending,
    });
    if (error) console.warn("[events] could not log booking change (run booking_events.sql):", error.message);
  } catch (cause) {
    console.warn("[events] could not log booking change:", cause);
  }
}

interface EventRow {
  id: string;
  reference: string;
  guest_name: string;
  seats: number;
  kind: BookingEvent["kind"];
  actor: BookingEvent["actor"];
  from_session_id: string | null;
  to_session_id: string | null;
  amount_cents: number | null;
  refunded: boolean;
  refund_pending: boolean;
  resolution: BookingEvent["resolution"];
  created_at: string;
}

/** Refunds still to decide first, then the last 30 days, newest first. */
export async function listBookingEvents(): Promise<BookingEvent[] | null> {
  if (!adminConfigured()) return null;
  const admin = createAdminClient();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("booking_events")
    .select("*")
    .or(`refund_pending.eq.true,created_at.gte.${since}`)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return null;

  return ((data ?? []) as EventRow[]).map((row) => ({
    id: row.id,
    reference: row.reference,
    guestName: row.guest_name,
    seats: row.seats,
    kind: row.kind,
    actor: row.actor,
    fromSessionId: row.from_session_id,
    toSessionId: row.to_session_id,
    amountCents: row.amount_cents,
    refunded: row.refunded,
    refundPending: row.refund_pending,
    resolution: row.resolution,
    createdAt: row.created_at,
  }));
}

export async function getBookingEvent(id: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("booking_events").select("*").eq("id", id).maybeSingle();
  return data as EventRow | null;
}

export async function resolveRefund(id: string, resolution: "refunded" | "kept") {
  const admin = createAdminClient();
  const { error } = await admin
    .from("booking_events")
    .update({
      refund_pending: false,
      resolution,
      resolved_at: new Date().toISOString(),
      ...(resolution === "refunded" ? { refunded: true } : {}),
    })
    .eq("id", id);
  if (error) throw new Error(error.message);
}
