"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowRight, Check, Flame, MapPin } from "lucide-react";
import {
  PRICE_PER_SEAT,
  SEATS_PER_SESSION,
  type Booking,
  type LocationId,
  type SaunaLocation,
} from "@/lib/data";
import { cn, dayOfMonth, endTime, formatDate, formatPrice, formatTime, weekday } from "@/lib/utils";
import { useBookings } from "@/components/BookingProvider";
import { SeatBadge } from "@/components/SeatBadge";
import { SeatStepper } from "@/components/SeatStepper";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Fields {
  name: string;
  email: string;
  phone: string;
}

/** "hamurana-2026-09-08-0630" -> the location, date and start it points at. */
function parseSessionId(id: string | null, known: SaunaLocation[]) {
  const match = id && /^([a-z]+)-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})$/.exec(id);
  if (!match) return null;
  const [, locationId, date, hours, minutes] = match;
  if (!known.some((l) => l.id === locationId)) return null;
  return {
    locationId: locationId as LocationId,
    date: date as string | null,
    start: `${hours}:${minutes}` as string | null,
  };
}

export function BookingFlow() {
  const params = useSearchParams();
  const { locations, sessions, seatsLeft, seatsTaken, addBooking, locationById } = useBookings();

  const requestedLocation = params.get("location");
  const requestedSession = params.get("session");

  // A deep link like /book?session=hamurana-2026-09-08-0630 opens on that slot.
  const linked = parseSessionId(requestedSession, locations);
  const initial = linked ?? {
    locationId: (locations.some((l) => l.id === requestedLocation)
      ? requestedLocation
      : locations[0]?.id) as LocationId,
    date: null,
    start: null,
  };

  const [locationId, setLocationId] = useState<LocationId>(initial.locationId);
  const [chosenDate, setChosenDate] = useState<string | null>(initial.date);
  const [start, setStart] = useState<string | null>(initial.start);
  const [chosenSeats, setChosenSeats] = useState(1);
  const [fields, setFields] = useState<Fields>({ name: "", email: "", phone: "" });
  const [errors, setErrors] = useState<Partial<Fields>>({});
  const [confirmed, setConfirmed] = useState<Booking | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const location = locationById(locationId);

  // Dates and slots come from the live roster, so anything the admin adds
  // shows up here too.
  const datesForLocation = useMemo(
    () =>
      [...new Set(sessions.filter((s) => s.locationId === locationId).map((s) => s.date))].sort(),
    [sessions, locationId],
  );

  // Fall back to the next date running if the roster changed under us.
  const date =
    chosenDate && datesForLocation.includes(chosenDate)
      ? chosenDate
      : (datesForLocation[0] ?? location?.dates[0]);

  const slotsForDate = useMemo(
    () =>
      sessions
        .filter((s) => s.locationId === locationId && s.date === date)
        .sort((a, b) => a.start.localeCompare(b.start))
        .map((s) => ({
          slot: s.start,
          id: s.id,
          closed: s.status === "closed",
          left: seatsLeft(s.id),
        })),
    [sessions, locationId, date, seatsLeft],
  );

  const sessionId = start ? `${locationId}-${date}-${start.replace(":", "")}` : null;
  const session = sessionId ? sessions.find((s) => s.id === sessionId) : undefined;

  const left = session ? seatsLeft(session.id) : 0;
  const taken = session ? seatsTaken(session.id) : 0;
  const max = Math.max(1, Math.min(left, SEATS_PER_SESSION));
  // Never let the seat count drift above what the session still has.
  const seats = Math.min(chosenSeats, max);

  function chooseLocation(next: LocationId) {
    setLocationId(next);
    setChosenDate(null);
    setStart(null);
  }

  function chooseDate(next: string) {
    setChosenDate(next);
    setStart(null);
  }

  const bookable = !!session && session.status === "open" && left > 0;
  const total = seats * PRICE_PER_SEAT;

  function validate() {
    const next: Partial<Fields> = {};
    if (fields.name.trim().length < 2) next.name = "Tell us who the booking is for.";
    if (!EMAIL_RE.test(fields.email.trim())) next.email = "We need a valid email for your receipt.";
    if (fields.phone.replace(/\D/g, "").length < 8) {
      next.phone = "A contact number, in case the weather turns.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!session || !bookable || submitting) return;
    if (!validate()) return;

    setSubmitting(true);
    setSubmitError(null);

    // Postgres holds the seat lock, so the server has the final say on whether
    // this booking fits.
    const result = await addBooking({
      sessionId: session.id,
      name: fields.name.trim(),
      email: fields.email.trim(),
      phone: fields.phone.trim(),
      seats: Math.min(seats, left),
    });

    setSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error);
      return;
    }

    setConfirmed(result.data);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function bookAnother() {
    setConfirmed(null);
    setSubmitError(null);
    setStart(null);
    setChosenSeats(1);
    setFields({ name: "", email: "", phone: "" });
    setErrors({});
  }

  if (confirmed) {
    return <Confirmation booking={confirmed} onAgain={bookAnother} />;
  }

  if (!location) {
    return (
      <div className="shell py-24 text-sm text-stone" role="status">
        No locations on the roster yet. Check back shortly.
      </div>
    );
  }

  return (
    <div className="shell grid gap-14 pb-28 lg:grid-cols-[1.35fr_1fr] lg:gap-20 lg:pb-36">
      <form onSubmit={submit} noValidate className="min-w-0">
        <Step index="01" title="Choose your water">
          <div className="grid gap-3 sm:grid-cols-2">
            {locations.map((option) => {
              const active = option.id === locationId;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => chooseLocation(option.id)}
                  aria-pressed={active}
                  className={cn(
                    "rounded-2xl border p-5 text-left transition-colors",
                    active
                      ? "border-ember-700 bg-ember-700/5"
                      : "border-clay bg-linen/40 hover:border-stone",
                  )}
                >
                  <span className="flex items-center justify-between gap-3">
                    <span className="font-display text-lg font-light text-ink">{option.name}</span>
                    {active && (
                      <Check
                        className="size-4 shrink-0 text-stone"
                        strokeWidth={2}
                        aria-hidden
                      />
                    )}
                  </span>
                  <span className="mt-1.5 block text-xs text-stone">{option.region}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-stone">
            <MapPin
              className="mt-px size-3.5 shrink-0 text-stone"
              strokeWidth={1.5}
              aria-hidden
            />
            Meet at {location.meetPoint}
          </p>
        </Step>

        <Step index="02" title="Pick a date">
          <div className="hide-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
            {datesForLocation.map((option) => {
              const active = option === date;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => chooseDate(option)}
                  aria-pressed={active}
                  aria-label={formatDate(option, { long: true })}
                  className={cn(
                    "flex w-20 shrink-0 flex-col items-center gap-1 rounded-2xl border py-4 transition-colors",
                    active
                      ? "border-ember-700 bg-ember-700 text-bone"
                      : "border-clay bg-linen/40 text-ink hover:border-stone",
                  )}
                >
                  <span
                    className={cn(
                      "text-[0.7rem] tracking-[0.14em] uppercase",
                      active ? "text-bone/80" : "text-stone",
                    )}
                  >
                    {weekday(option)}
                  </span>
                  <span className="font-display text-2xl font-light tabular-nums">
                    {dayOfMonth(option)}
                  </span>
                  <span className={cn("text-[0.7rem]", active ? "text-bone/80" : "text-stone")}>
                    {formatDate(option).split(" ").at(-1)}
                  </span>
                </button>
              );
            })}
          </div>
        </Step>

        <Step index="03" title="Choose your hour">
          <div className="grid gap-3 sm:grid-cols-2">
            {slotsForDate.map((option) => {
              const active = option.slot === start;
              const disabled = option.closed || option.left === 0;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => setStart(option.slot)}
                  aria-pressed={active}
                  className={cn(
                    "flex items-center justify-between gap-4 rounded-2xl border p-5 text-left transition-colors",
                    active
                      ? "border-ember-700 bg-ember-700/5"
                      : "border-clay bg-linen/40 hover:border-stone",
                    disabled && "cursor-not-allowed opacity-60 hover:border-clay",
                  )}
                >
                  <span>
                    <span className="block font-display text-lg font-light text-ink">
                      {formatTime(option.slot)}
                    </span>
                    <span className="mt-0.5 block text-xs text-stone">
                      until {endTime(option.slot)}
                    </span>
                  </span>
                  <SeatBadge
                    left={option.left}
                    capacity={SEATS_PER_SESSION}
                    tone="light"
                    closed={option.closed}
                  />
                </button>
              );
            })}
            {slotsForDate.length === 0 && (
              <p className="text-sm text-stone">
                Nothing running at {location?.name ?? "this location"} on that date. Try another.
              </p>
            )}
          </div>
        </Step>

        <Step index="04" title="How many seats?">
          {session ? (
            <SeatStepper
              value={seats}
              onChange={setChosenSeats}
              max={max}
              capacity={SEATS_PER_SESSION}
              taken={taken}
              tone="light"
              className="max-w-md"
            />
          ) : (
            <p className="text-sm text-stone">
              Choose an hour above and the bench will appear here.
            </p>
          )}
        </Step>

        <Step index="05" title="Your details" last>
          <div className="grid max-w-xl gap-5">
            <Field
              id="name"
              label="Full name"
              value={fields.name}
              error={errors.name}
              autoComplete="name"
              onChange={(value) => setFields((f) => ({ ...f, name: value }))}
            />
            <Field
              id="email"
              label="Email"
              type="email"
              value={fields.email}
              error={errors.email}
              autoComplete="email"
              onChange={(value) => setFields((f) => ({ ...f, email: value }))}
            />
            <Field
              id="phone"
              label="Mobile"
              type="tel"
              value={fields.phone}
              error={errors.phone}
              autoComplete="tel"
              onChange={(value) => setFields((f) => ({ ...f, phone: value }))}
            />
          </div>

          {submitError && (
            <p role="alert" className="mt-8 text-sm text-red-700">
              {submitError}
            </p>
          )}

          <button
            type="submit"
            disabled={!bookable || submitting}
            className="group mt-10 inline-flex items-center gap-3 rounded-full bg-ember-700 px-8 py-4 text-sm font-medium text-bone transition-colors hover:bg-ember-600 disabled:cursor-not-allowed disabled:bg-clay disabled:text-stone"
          >
            {submitting
              ? "Reserving your seats…"
              : bookable
                ? `Confirm ${seats} ${seats === 1 ? "seat" : "seats"} · ${formatPrice(total)}`
                : "Choose a session first"}
            {bookable && !submitting && (
              <ArrowRight
                className="size-4 transition-transform duration-300 group-hover:translate-x-1"
                strokeWidth={1.75}
                aria-hidden
              />
            )}
          </button>
          <p className="mt-4 max-w-md text-xs leading-relaxed text-stone">
            No card needed for this demo — you will get a reference straight away. Free to
            reschedule up to 24 hours before your session.
          </p>
        </Step>
      </form>

      <aside className="lg:sticky lg:top-28 lg:h-fit">
        <div className="rounded-3xl bg-ink p-8 text-mist md:p-10">
          <p className="eyebrow text-clay">Your session</p>

          <h2 className="mt-5 font-display text-2xl font-light text-bone">{location.name}</h2>
          <p className="mt-1.5 text-sm text-mist-dim">{location.region}</p>

          <dl className="mt-9 space-y-5 border-t border-white/10 pt-8 text-sm">
            <Row label="Date" value={formatDate(date, { long: true })} />
            <Row
              label="Time"
              value={start ? `${formatTime(start)} – ${endTime(start)}` : "Not chosen yet"}
              muted={!start}
            />
            <Row label="Seats" value={session ? String(seats) : "—"} muted={!session} />
            <Row label="Per seat" value={formatPrice(PRICE_PER_SEAT)} />
          </dl>

          <div className="mt-8 flex items-baseline justify-between border-t border-white/10 pt-8">
            <span className="text-sm text-mist-dim">Total</span>
            <span className="font-display text-3xl font-light tabular-nums text-bone">
              {session ? formatPrice(total) : "—"}
            </span>
          </div>

          {session && (
            <div className="mt-8">
              <SeatBadge
                left={left}
                capacity={SEATS_PER_SESSION}
                closed={session.status === "closed"}
              />
            </div>
          )}

          <p className="mt-8 flex gap-3 rounded-2xl bg-white/5 p-5 text-xs leading-relaxed text-mist">
            <Flame className="mt-px size-4 shrink-0 text-clay" strokeWidth={1.5} aria-hidden />
            Bring two towels, swimwear and a water bottle. Arrive ten minutes early for the fire
            briefing.
          </p>
        </div>
      </aside>
    </div>
  );
}

function Step({
  index,
  title,
  children,
  last,
}: {
  index: string;
  title: string;
  children: React.ReactNode;
  last?: boolean;
}) {
  return (
    <section className={cn("border-clay py-10 first:pt-0", !last && "border-b")}>
      <h2 className="flex items-baseline gap-4">
        <span className="font-display text-sm font-light tabular-nums text-stone">{index}</span>
        <span className="font-display text-xl font-light text-ink md:text-2xl">{title}</span>
      </h2>
      <div className="mt-7">{children}</div>
    </section>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-6">
      <dt className="text-mist-dim">{label}</dt>
      <dd className={cn("text-right", muted ? "text-mist-dim" : "text-bone")}>{value}</dd>
    </div>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  error,
  type = "text",
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="block text-xs font-medium tracking-[0.08em] text-stone uppercase"
      >
        {label}
      </label>
      <input
        id={id}
        name={id}
        type={type}
        value={value}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(
          "mt-2.5 w-full rounded-xl border bg-linen/40 px-4 py-3.5 text-sm text-ink transition-colors focus:bg-bone",
          error ? "border-ember-700" : "border-clay hover:border-stone",
        )}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function Confirmation({ booking, onAgain }: { booking: Booking; onAgain: () => void }) {
  const { sessionById, locationById } = useBookings();
  const session = sessionById(booking.sessionId);
  const location = session ? locationById(session.locationId) : null;

  return (
    <div className="shell pb-28 lg:pb-36">
      <div className="mx-auto max-w-2xl rounded-3xl border border-clay bg-linen/50 p-9 text-center md:p-14">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-ember-700 text-bone">
          <Check className="size-6" strokeWidth={1.75} aria-hidden />
        </span>

        <h2 className="mt-8 font-display text-3xl font-extralight text-ink md:text-4xl">
          You&rsquo;re on the bench.
        </h2>
        <p className="mx-auto mt-5 max-w-md text-sm leading-relaxed text-stone">
          A confirmation is on its way to {booking.email}. Show this reference when you arrive.
        </p>

        <p className="mt-9 inline-flex rounded-full border border-ember-700 px-6 py-2.5 font-display text-lg font-light tracking-[0.16em] text-ink">
          {booking.reference}
        </p>

        {session && location && (
          <dl className="mt-11 grid gap-5 border-t border-clay pt-9 text-left text-sm sm:grid-cols-2">
            <Detail label="Location" value={location.name} />
            <Detail label="Meet point" value={location.meetPoint} />
            <Detail label="Date" value={formatDate(session.date, { long: true })} />
            <Detail
              label="Time"
              value={`${formatTime(session.start)} – ${endTime(session.start)}`}
            />
            <Detail label="Seats" value={`${booking.seats} of ${session.capacity}`} />
            <Detail label="Total paid" value={formatPrice(booking.seats * PRICE_PER_SEAT)} />
          </dl>
        )}

        <div className="mt-12 flex flex-col items-center justify-center gap-4 sm:flex-row">
          <button
            type="button"
            onClick={onAgain}
            className="rounded-full bg-ember-700 px-7 py-3.5 text-sm font-medium text-bone transition-colors hover:bg-ember-600"
          >
            Book another session
          </button>
          <Link
            href={`/manage?reference=${encodeURIComponent(booking.reference)}&email=${encodeURIComponent(booking.email)}`}
            className="text-sm text-stone underline decoration-clay underline-offset-8 transition-colors hover:text-ink hover:decoration-stone"
          >
            Reschedule or cancel
          </Link>
          <Link
            href="/"
            className="text-sm text-stone underline decoration-clay underline-offset-8 transition-colors hover:text-ink hover:decoration-stone"
          >
            Back to the homepage
          </Link>
        </div>
      </div>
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
