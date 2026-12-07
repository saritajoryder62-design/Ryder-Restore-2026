"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowRight, RotateCcw, X } from "lucide-react";
import type { BookingEvent } from "@/lib/booking-events";
import { useAdminApi } from "@/components/AdminApi";
import { useBookings } from "@/components/BookingProvider";
import { cn, formatDate, formatPrice, formatTime } from "@/lib/utils";

// Booking changes: every cancellation and move, with refunds still to decide //

export function BookingChangesPanel() {
  const { sessionById, locationById, sessions } = useBookings();
  const { listBookingChanges, keepBookingPayment, refundBookingChange } = useAdminApi();
  const [events, setEvents] = useState<BookingEvent[] | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await listBookingChanges();
    if (!result.ok) return setError(result.error);
    setError(null);
    setEvents(result.data);
  }, [listBookingChanges]);

  // Reload whenever the roster refreshes (sessions change identity on refresh).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, sessions]);

  function slot(sessionId: string | null) {
    const session = sessionId ? sessionById(sessionId) : undefined;
    if (!session) return "a past session";
    const place = locationById(session.locationId)?.name ?? "";
    return `${place} · ${formatDate(session.date)} · ${formatTime(session.start)}`;
  }

  async function decide(event: BookingEvent, action: "refund" | "keep") {
    if (action === "refund") {
      const amount = event.amountCents ? formatPrice(event.amountCents / 100) : "the payment";
      if (!window.confirm(`Refund ${amount} to ${event.guestName} (${event.reference})? This cannot be undone.`)) return;
    }
    setBusy(event.id);
    setError(null);
    try {
      const result = action === "refund" ? await refundBookingChange(event.id) : await keepBookingPayment(event.id);
      if (!result.ok) setError(result.error);
      await load();
    } catch {
      setError("That did not go through. Try again in a moment.");
    } finally {
      setBusy(null);
    }
  }

  const toDecide = events?.filter((event) => event.refundPending) ?? [];
  const history = events?.filter((event) => !event.refundPending) ?? [];

  return (
    <section aria-labelledby="booking-changes-heading" className="mt-14">
      <p className="eyebrow text-ember-700">Guests</p>
      <h2 id="booking-changes-heading" className="mt-3 font-display text-3xl font-extralight text-ink">
        Booking changes
      </h2>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-stone">
        Cancellations and moves from the last 30 days. Paid cancellations without an automatic
        refund wait here until you decide.
      </p>

      {error && (
        <p role="alert" className="mt-4 text-sm text-ember-700">
          {error}
        </p>
      )}

      {events === undefined ? (
        <p className="mt-6 text-sm text-stone">Loading…</p>
      ) : events === null ? (
        <p className="mt-6 rounded-2xl border border-clay px-5 py-4 text-sm text-stone">
          Run supabase/migrations/booking_events.sql to start logging booking changes.
        </p>
      ) : (
        <>
          {toDecide.length > 0 && (
            <div className="mt-6 rounded-3xl border border-ember-700 bg-bone p-6">
              <h3 className="text-sm font-medium text-ink">
                Refunds to decide <span className="text-stone">({toDecide.length})</span>
              </h3>
              <ul className="mt-4 divide-y divide-clay">
                {toDecide.map((event) => (
                  <li key={event.id} className="flex flex-wrap items-center gap-4 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-ink">
                        {event.guestName} · {event.reference} · {event.seats} seat{event.seats === 1 ? "" : "s"}
                        {event.amountCents ? ` · ${formatPrice(event.amountCents / 100)} paid` : ""}
                      </p>
                      <p className="mt-1 text-xs text-stone">
                        Cancelled {when(event.createdAt)} · was booked for {slot(event.fromSessionId)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy === event.id}
                      onClick={() => decide(event, "refund")}
                      className="inline-flex items-center gap-2 rounded-full bg-ember-700 px-4 py-2 text-sm font-medium text-bone transition-colors hover:bg-ember-600 disabled:opacity-50"
                    >
                      <RotateCcw className="size-4" strokeWidth={1.75} aria-hidden />
                      {busy === event.id ? "Working…" : "Refund"}
                    </button>
                    <button
                      type="button"
                      disabled={busy === event.id}
                      onClick={() => decide(event, "keep")}
                      className="inline-flex items-center gap-2 rounded-full border border-clay px-4 py-2 text-sm text-stone transition-colors hover:border-stone hover:text-ink disabled:opacity-50"
                    >
                      <X className="size-4" strokeWidth={1.75} aria-hidden />
                      Keep payment
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {history.length === 0 ? (
            <p className="mt-6 rounded-2xl border border-clay px-5 py-4 text-sm text-stone">
              No cancellations or moves in the last 30 days.
            </p>
          ) : (
            <ul className="mt-6 divide-y divide-clay rounded-3xl border border-clay bg-bone px-6">
              {history.map((event) => (
                <li key={event.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-4 text-sm">
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-xs",
                      event.kind === "cancelled" ? "bg-ember-700/10 text-ember-700" : "bg-ink/10 text-ink",
                    )}
                  >
                    {event.kind === "cancelled" ? "Cancelled" : "Moved"}
                  </span>
                  <span className="text-ink">
                    {event.guestName} · {event.reference}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 text-stone">
                    {slot(event.fromSessionId)}
                    {event.kind === "moved" && (
                      <>
                        <ArrowRight className="size-3.5 shrink-0" aria-label="to" />
                        {slot(event.toSessionId)}
                      </>
                    )}
                  </span>
                  <span className="ml-auto text-xs text-stone">
                    {outcome(event)} · by {event.actor === "guest" ? "guest" : "you"} · {when(event.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function outcome(event: BookingEvent) {
  if (event.kind === "moved") return "Payment unchanged";
  if (event.refunded || event.resolution === "refunded") return "Refunded";
  if (event.resolution === "kept") return "Payment kept";
  return event.amountCents ? "Not refunded" : "Unpaid";
}

function when(iso: string) {
  return new Date(iso).toLocaleString("en-NZ", {
    timeZone: "Pacific/Auckland",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
