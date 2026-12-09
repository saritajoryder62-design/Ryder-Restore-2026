"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { ArrowRight, Flame, MapPin } from "lucide-react";
import {
  CANCELLATION_POLICY,
  PRICE_PER_SEAT,
  SEATS_PER_SESSION,
  type LocationId,
  type SaunaLocation,
} from "@/lib/data";
import {
  cn,
  dayOfMonth,
  endTime,
  formatDate,
  formatPrice,
  formatTime,
  slotPhase,
  weekday,
  type SlotPhase,
} from "@/lib/utils";
import { useBookings } from "@/components/BookingProvider";
import { useNow } from "@/components/useNow";
import { SeatBadge } from "@/components/SeatBadge";
import { SeatStepper } from "@/components/SeatStepper";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The roster only ever offers the week ahead, today included. */
const WINDOW_DAYS = 7;

/** Local YYYY-MM-DD, so "today" is the guest's today, not UTC's. */
function isoDay(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function nextSevenDays() {
  const today = new Date();
  return Array.from({ length: WINDOW_DAYS }, (_, offset) => {
    const day = new Date(today);
    day.setDate(today.getDate() + offset);
    return isoDay(day);
  });
}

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
  const { locations, sessions, seatsLeft, seatsTaken, startCheckout, locationById } = useBookings();

  const requestedSession = params.get("session");

  // A deep link like /book?session=hamurana-2026-09-08-0630 opens on that slot.
  const linked = parseSessionId(requestedSession, locations);

  const [chosenDate, setChosenDate] = useState<string | null>(linked?.date ?? null);
  const [chosenSessionId, setChosenSessionId] = useState<string | null>(
    linked ? requestedSession : null,
  );
  const [chosenSeats, setChosenSeats] = useState(1);
  const [fields, setFields] = useState<Fields>({ name: "", email: "", phone: "" });
  const [errors, setErrors] = useState<Partial<Fields>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Only the week ahead is bookable, whatever else sits on the roster.
  const week = useMemo(() => nextSevenDays(), []);

  // Ticks while the page is open, so a slot closes at its cutoff without a reload.
  const now = useNow();
  const phaseOf = useCallback(
    (session: { date: string; start: string }): SlotPhase =>
      now === null ? "open" : slotPhase(session.date, session.start, now),
    [now],
  );

  /** One card per day: the locations running that day, and the seats going. */
  const days = useMemo(
    () =>
      week.map((date) => {
        // A session drops off the list once it has started.
        const onDay = sessions
          .filter((session) => session.date === date && phaseOf(session) !== "started")
          .sort((a, b) => a.start.localeCompare(b.start));

        // Admin sets the location per session, so a day names whatever it runs.
        const names = [...new Set(onDay.map((session) => session.locationId))]
          .map((id) => locationById(id)?.name)
          .filter((name): name is string => Boolean(name));

        // Only sessions still taking bookings count towards the seats free.
        const bookableToday = onDay.filter(
          (session) => session.status === "open" && phaseOf(session) === "open",
        );

        return {
          date,
          sessions: onDay,
          locationNames: names,
          seatsLeft: bookableToday.reduce((total, session) => total + seatsLeft(session.id), 0),
        };
      }),
    [week, sessions, locationById, seatsLeft, phaseOf],
  );

  // Open on the first day with a seat going, unless a link named one.
  const fallbackDate =
    days.find((day) => day.seatsLeft > 0)?.date ?? days.find((day) => day.sessions.length)?.date;

  const date = chosenDate && week.includes(chosenDate) ? chosenDate : fallbackDate;
  const day = days.find((entry) => entry.date === date);

  const slotsForDate = useMemo(
    () =>
      (day?.sessions ?? []).map((session) => ({
        id: session.id,
        slot: session.start,
        locationName: locationById(session.locationId)?.name ?? "",
        closed: session.status === "closed",
        phase: phaseOf(session),
        left: seatsLeft(session.id),
      })),
    [day, locationById, seatsLeft, phaseOf],
  );

  const session = chosenSessionId ? sessions.find((s) => s.id === chosenSessionId) : undefined;
  const location = session ? locationById(session.locationId) : undefined;

  const left = session ? seatsLeft(session.id) : 0;
  const taken = session ? seatsTaken(session.id) : 0;
  const max = Math.max(1, Math.min(left, SEATS_PER_SESSION));
  // Never let the seat count drift above what the session still has.
  const seats = Math.min(chosenSeats, max);

  function chooseDate(next: string) {
    setChosenDate(next);
    setChosenSessionId(null);
  }

  const phase = session ? phaseOf(session) : "open";
  const bookable = !!session && session.status === "open" && phase === "open" && left > 0;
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

    // Postgres holds the seats, then Stripe takes the payment. The booking is
    // only confirmed once Stripe says it was paid.
    const result = await startCheckout({
      sessionId: session.id,
      name: fields.name.trim(),
      email: fields.email.trim(),
      phone: fields.phone.trim(),
      seats: Math.min(seats, left),
    });

    if (!result.ok) {
      setSubmitting(false);
      setSubmitError(result.error);
      return;
    }

    // Leaving for Stripe; the button stays disabled so nobody double-pays.
    window.location.assign(result.data.url);
  }

  if (locations.length === 0) {
    return (
      <div className="shell py-24 text-sm text-stone" role="status">
        No locations on the roster yet. Check back shortly.
      </div>
    );
  }

  if (!date) {
    return (
      <div className="shell py-24 text-sm text-stone" role="status">
        Nothing on the roster for the coming week. Check back shortly.
      </div>
    );
  }

  return (
    <div className="shell grid gap-14 pb-28 lg:grid-cols-[1.35fr_1fr] lg:gap-20 lg:pb-36">
      <form onSubmit={submit} noValidate className="min-w-0">
        <Step index="01" title="The week ahead">
          <div className="grid gap-3 sm:grid-cols-2">
            {days.map((option) => {
              const active = option.date === date;
              const running = option.sessions.length > 0;
              const full = running && option.seatsLeft === 0;

              return (
                <button
                  key={option.date}
                  type="button"
                  disabled={!running}
                  onClick={() => chooseDate(option.date)}
                  aria-pressed={active}
                  className={cn(
                    "flex items-center gap-4 rounded-2xl border p-4 text-left transition-colors",
                    active
                      ? "border-ember-700 bg-ember-700/5"
                      : "border-clay bg-linen/40 hover:border-stone",
                    !running && "cursor-not-allowed opacity-50 hover:border-clay",
                  )}
                >
                  {/* The full date replaces the "WED 9" tile for screen readers, and the
                      place and seats left stay in the name ("Fully booked" too). */}
                  <span className="sr-only">{formatDate(option.date, { long: true })}, </span>
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-14 shrink-0 flex-col items-center justify-center rounded-xl",
                      active ? "bg-ember-700 text-bone" : "bg-bone text-ink",
                    )}
                  >
                    <span
                      className={cn(
                        "text-[0.62rem] tracking-[0.14em] uppercase",
                        active ? "text-bone" : "text-stone",
                      )}
                    >
                      {weekday(option.date)}
                    </span>
                    <span className="font-display text-xl font-light tabular-nums">
                      {dayOfMonth(option.date)}
                    </span>
                  </span>

                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 font-display text-base font-light text-ink">
                      <MapPin className="size-3.5 shrink-0 text-stone" strokeWidth={1.5} aria-hidden />
                      <span className="truncate">
                        {running ? option.locationNames.join(" · ") : "No fire"}
                      </span>
                    </span>
                    <span className="mt-1 block text-xs text-stone">
                      {!running
                        ? "Nothing on the roster"
                        : full
                          ? "Fully booked"
                          : `${option.sessions.length} ${option.sessions.length === 1 ? "session" : "sessions"} · ${option.seatsLeft} seats free`}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-5 text-xs leading-relaxed text-stone">
            We publish a week at a time. The trailer mostly lives at the Ng&#257;kuru home farm and
            travels from there.
          </p>
        </Step>

        <Step index="02" title="Choose your hour">
          <div className="grid gap-3 sm:grid-cols-2">
            {slotsForDate.map((option) => {
              const active = option.id === chosenSessionId;
              const disabled = option.closed || option.phase !== "open" || option.left === 0;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => setChosenSessionId(option.id)}
                  aria-pressed={active}
                  className={cn(
                    "flex items-center justify-between gap-4 rounded-2xl border p-5 text-left transition-colors",
                    active
                      ? "border-ember-700 bg-ember-700/5"
                      : "border-clay bg-linen/40 hover:border-stone",
                    disabled && "cursor-not-allowed opacity-60 hover:border-clay",
                  )}
                >
                  <span className="min-w-0">
                    <span className="block font-display text-lg font-light text-ink">
                      {formatTime(option.slot)}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-stone">
                      until {endTime(option.slot)} · {option.locationName}
                    </span>
                  </span>
                  <SeatBadge
                    left={option.left}
                    capacity={SEATS_PER_SESSION}
                    tone="light"
                    closed={option.closed}
                    phase={option.phase}
                  />
                </button>
              );
            })}
            {slotsForDate.length === 0 && (
              <p className="text-sm text-stone">
                No fire on that day. Pick another from the week above.
              </p>
            )}
          </div>
        </Step>

        <Step index="03" title="How many seats?">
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

        <Step index="04" title="Your details" last>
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
              ? "Taking you to checkout…"
              : bookable
                ? `Pay ${formatPrice(total)} · ${seats} ${seats === 1 ? "seat" : "seats"}`
                : session
                  ? "This session is no longer taking bookings"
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
            Payment is taken securely by Stripe — your card details never touch this site.{" "}
            {CANCELLATION_POLICY.short} By booking you agree to our{" "}
            <Link href="/terms" className="text-ember-700 underline underline-offset-4">
              terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="text-ember-700 underline underline-offset-4">
              privacy policy
            </Link>
            .
          </p>
        </Step>
      </form>

      <aside className="lg:sticky lg:top-28 lg:h-fit">
        <div className="rounded-3xl bg-ink p-8 text-mist md:p-10">
          <p className="eyebrow text-clay">Your session</p>

          <h2 className="mt-5 font-display text-2xl font-light text-bone">
            {location?.name ?? "Pick an hour"}
          </h2>
          <p className="mt-1.5 text-sm text-mist-dim">
            {location?.region ?? (day?.locationNames.join(" · ") || "The week ahead")}
          </p>

          <dl className="mt-9 space-y-5 border-t border-white/10 pt-8 text-sm">
            <Row label="Date" value={formatDate(date, { long: true })} />
            <Row
              label="Time"
              value={
                session ? `${formatTime(session.start)} – ${endTime(session.start)}` : "Not chosen yet"
              }
              muted={!session}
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
                phase={phase}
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

