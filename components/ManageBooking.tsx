"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check, CalendarDays, X } from "lucide-react";
import { cancelBooking, findBooking, rescheduleBooking } from "@/app/actions";
import { useBookings } from "@/components/BookingProvider";
import { PRICE_PER_SEAT, type Booking } from "@/lib/data";
import { cn, endTime, formatDate, formatPrice, formatTime, slotPhase } from "@/lib/utils";

type Outcome = { kind: "cancelled" | "moved"; booking: Booking } | null;

/**
 * Guest self-service. The reference and the booking email are the only key —
 * they are checked in Postgres, so nothing here decides who may change what.
 */
export function ManageBooking() {
  const params = useSearchParams();
  const { sessions, locationById, seatsLeft, sessionById } = useBookings();

  // A link from the confirmation email carries both halves of the key, so the
  // form starts filled in and looks itself up once.
  const linkedReference = params.get("reference") ?? "";
  const linkedEmail = params.get("email") ?? "";

  const [reference, setReference] = useState(linkedReference);
  const [email, setEmail] = useState(linkedEmail);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState("");
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  const lookup = useCallback(async (ref: string, mail: string) => {
    setBusy(true);
    setError(null);
    const result = await findBooking(ref, mail);
    setBusy(false);
    if (!result.ok) {
      setBooking(null);
      setError(result.error);
      return;
    }
    setBooking(result.data);
  }, []);

  const autoLookedUp = useRef(false);

  useEffect(() => {
    if (autoLookedUp.current || !linkedReference || !linkedEmail) return;
    autoLookedUp.current = true;
    void lookup(linkedReference, linkedEmail);
  }, [linkedReference, linkedEmail, lookup]);

  // The booking page publishes a week at a time; moves stay inside that window.
  const { today, lastDay } = useMemo(() => {
    const iso = (date: Date) =>
      [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
      ].join("-");

    const now = new Date();
    const end = new Date(now);
    end.setDate(now.getDate() + 6);
    return { today: iso(now), lastDay: iso(end) };
  }, []);

  /** Open sessions in the week ahead with room for this booking's seats. */
  const options = useMemo(() => {
    if (!booking) return [];
    return sessions
      .filter(
        (session) =>
          session.status === "open" &&
          session.date >= today &&
          session.date <= lastDay &&
          session.id !== booking.sessionId &&
          // Nothing inside its booking cutoff, or already under way.
          slotPhase(session.date, session.start) === "open" &&
          seatsLeft(session.id) >= booking.seats,
      )
      .sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`));
  }, [booking, sessions, seatsLeft, today, lastDay]);

  async function onLookup(event: React.FormEvent) {
    event.preventDefault();
    await lookup(reference, email);
  }

  async function onCancel() {
    if (!booking) return;
    setBusy(true);
    setError(null);
    // try/finally: if the request itself fails (network drop, server error),
    // the button must still come back instead of saying "Cancelling…" forever.
    let result: Awaited<ReturnType<typeof cancelBooking>>;
    try {
      result = await cancelBooking(booking.reference, booking.email);
    } catch {
      result = { ok: false, error: "That did not go through. Check your connection and try again." };
    } finally {
      setBusy(false);
    }
    if (!result.ok) return setError(result.error);
    setOutcome({ kind: "cancelled", booking: result.data });
    setBooking(result.data);
    setConfirmingCancel(false);
  }

  async function onReschedule(event: React.FormEvent) {
    event.preventDefault();
    if (!booking || !choice) return;
    setBusy(true);
    setError(null);
    let result: Awaited<ReturnType<typeof rescheduleBooking>>;
    try {
      result = await rescheduleBooking(booking.reference, booking.email, choice);
    } catch {
      result = { ok: false, error: "That did not go through. Check your connection and try again." };
    } finally {
      setBusy(false);
    }
    if (!result.ok) return setError(result.error);
    setOutcome({ kind: "moved", booking: result.data });
    setBooking(result.data);
    setChoice("");
  }

  const session = booking ? sessionById(booking.sessionId) : null;
  const location = session ? locationById(session.locationId) : null;
  const active = booking?.status === "confirmed";

  return (
    <div className="shell pb-28 lg:pb-36">
      <div className="mx-auto max-w-2xl">
        {outcome && (
          <div
            role="status"
            className="mb-10 flex items-start gap-4 rounded-2xl border border-ember-700/30 bg-linen p-6"
          >
            <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-ember-700 text-bone">
              <Check className="size-4" strokeWidth={2} aria-hidden />
            </span>
            <div>
              <p className="font-display text-lg font-light text-ink">
                {outcome.kind === "cancelled" ? "Booking cancelled." : "Booking moved."}
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-stone">
                We have emailed {outcome.booking.email} to confirm
                {outcome.kind === "cancelled"
                  ? outcome.booking.status === "refunded"
                    ? `. Your ${formatPrice(outcome.booking.seats * PRICE_PER_SEAT)} refund is on its way to your card and usually shows in 5 to 10 working days.`
                    : ", and the seats are back on the bench."
                  : " the new time."}
              </p>
            </div>
          </div>
        )}

        {!booking && (
          <form
            onSubmit={onLookup}
            className="rounded-3xl border border-clay bg-linen/50 p-8 md:p-11"
          >
            <h2 className="font-display text-2xl font-extralight text-ink">Find your booking</h2>
            <p className="mt-3 text-sm leading-relaxed text-stone">
              Use the reference from your confirmation email, and the email address you booked
              with.
            </p>

            <div className="mt-8 grid gap-5 sm:grid-cols-2">
              <Field
                id="reference"
                label="Reference"
                value={reference}
                placeholder="RR-7K2M9QX4TD"
                onChange={setReference}
              />
              <Field
                id="email"
                label="Email"
                type="email"
                value={email}
                placeholder="you@example.com"
                onChange={setEmail}
              />
            </div>

            {error && (
              <p role="alert" className="mt-5 text-sm text-red-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mt-8 w-full rounded-full bg-ember-700 px-7 py-3.5 text-sm font-medium text-bone transition-colors hover:bg-ember-600 disabled:opacity-60 sm:w-auto"
            >
              {busy ? "Looking…" : "Find booking"}
            </button>
          </form>
        )}

        {booking && (
          <div className="rounded-3xl border border-clay bg-linen/50 p-8 md:p-11">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="eyebrow text-stone">Booking</p>
                <p className="mt-3 font-display text-2xl font-light tracking-[0.14em] text-ink">
                  {booking.reference}
                </p>
              </div>
              <span
                className={cn(
                  "rounded-full px-4 py-1.5 text-xs tracking-[0.08em] uppercase",
                  active ? "bg-ember-700 text-bone" : "border border-stone/30 text-stone",
                )}
              >
                {booking.status}
              </span>
            </div>

            {session && location && (
              <dl className="mt-9 grid gap-5 border-t border-clay pt-8 text-sm sm:grid-cols-2">
                <Detail label="Name" value={booking.name} />
                <Detail label="Location" value={location.name} />
                <Detail label="Meet point" value={location.meetPoint} />
                <Detail label="Date" value={formatDate(session.date, { long: true })} />
                <Detail
                  label="Time"
                  value={`${formatTime(session.start)} – ${endTime(session.start)}`}
                />
                <Detail
                  label="Seats"
                  value={`${booking.seats} · ${formatPrice(booking.seats * PRICE_PER_SEAT)}`}
                />
              </dl>
            )}

            {error && (
              <p role="alert" className="mt-6 text-sm text-red-700">
                {error}
              </p>
            )}

            {active ? (
              <>
                <form onSubmit={onReschedule} className="mt-10 border-t border-clay pt-8">
                  <h3 className="flex items-center gap-2.5 font-display text-lg font-light text-ink">
                    <CalendarDays className="size-4 text-stone" strokeWidth={1.75} aria-hidden />
                    Move to another session
                  </h3>

                  {options.length === 0 ? (
                    <p className="mt-4 text-sm text-stone">
                      No other session currently has room for {booking.seats}{" "}
                      {booking.seats === 1 ? "seat" : "seats"}.
                    </p>
                  ) : (
                    <>
                      <label htmlFor="session" className="sr-only">
                        New session
                      </label>
                      <select
                        id="session"
                        value={choice}
                        onChange={(event) => setChoice(event.target.value)}
                        className="mt-5 w-full rounded-2xl border border-clay bg-bone px-5 py-3.5 text-sm text-ink"
                      >
                        <option value="">Choose a new time…</option>
                        {options.map((option) => {
                          const where = locationById(option.locationId);
                          return (
                            <option key={option.id} value={option.id}>
                              {where?.name} — {formatDate(option.date, { long: true })},{" "}
                              {formatTime(option.start)} ({seatsLeft(option.id)} free)
                            </option>
                          );
                        })}
                      </select>

                      <button
                        type="submit"
                        disabled={busy || !choice}
                        className="mt-5 w-full rounded-full bg-ink px-7 py-3.5 text-sm font-medium text-bone transition-colors hover:bg-bark disabled:opacity-50 sm:w-auto"
                      >
                        {busy ? "Moving…" : "Move booking"}
                      </button>
                    </>
                  )}
                </form>

                <div className="mt-10 border-t border-clay pt-8">
                  <h3 className="flex items-center gap-2.5 font-display text-lg font-light text-ink">
                    <X className="size-4 text-stone" strokeWidth={1.75} aria-hidden />
                    Cancel this booking
                  </h3>

                  {confirmingCancel ? (
                    <div className="mt-5 flex flex-wrap items-center gap-4">
                      <p className="text-sm text-stone">
                        This releases {booking.seats} {booking.seats === 1 ? "seat" : "seats"}. It
                        cannot be undone.
                      </p>
                      <div className="flex gap-3">
                        <button
                          type="button"
                          onClick={onCancel}
                          disabled={busy}
                          className="rounded-full bg-red-800 px-6 py-3 text-sm font-medium text-bone transition-colors hover:bg-red-700 disabled:opacity-60"
                        >
                          {busy ? "Cancelling…" : "Yes, cancel it"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingCancel(false)}
                          className="rounded-full border border-clay px-6 py-3 text-sm text-stone transition-colors hover:text-ink"
                        >
                          Keep it
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingCancel(true)}
                      className="mt-5 rounded-full border border-stone/30 px-6 py-3 text-sm text-stone transition-colors hover:border-stone hover:text-ink"
                    >
                      Cancel booking
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="mt-9 border-t border-clay pt-8 text-sm leading-relaxed text-stone">
                This booking is {booking.status} and no longer holds a seat.{" "}
                <Link href="/book#booking" className="text-ember-700 underline underline-offset-4">
                  Book another session
                </Link>
                .
              </p>
            )}

            <button
              type="button"
              onClick={() => {
                setBooking(null);
                setOutcome(null);
                setError(null);
              }}
              className="mt-10 text-sm text-stone underline decoration-clay underline-offset-8 transition-colors hover:text-ink"
            >
              Look up a different booking
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-xs tracking-[0.08em] text-stone uppercase">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="mt-2 w-full rounded-2xl border border-clay bg-bone px-5 py-3.5 text-sm text-ink placeholder:text-mist-dim"
      />
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs tracking-[0.08em] text-stone uppercase">{label}</dt>
      <dd className="mt-1.5 text-ink">{value}</dd>
    </div>
  );
}
