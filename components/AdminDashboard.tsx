"use client";

import { useCallback, useMemo, useState } from "react";
import { ChevronDown, Lock, LogOut, Plus, Unlock } from "lucide-react";
import {
  PRICE_PER_SEAT,
  SEATS_PER_SESSION,
  type Booking,
  type LocationId,
  type SaunaLocation,
  type Session,
} from "@/lib/data";
import { signOut } from "@/app/actions";
import type { ActionResult } from "@/app/actions";
import {
  addDays,
  cn,
  endTime,
  formatDate,
  formatPrice,
  formatTime,
  isoWeekday,
  nzToday,
} from "@/lib/utils";
import { useBookings } from "@/components/BookingProvider";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SeatBadge } from "@/components/SeatBadge";

type LocationFilter = LocationId | "all";
type View = "upcoming" | "past";

/** How far ahead the calendar looks. */
const DAYS_AHEAD = 30;

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** For a server action that threw rather than returning an error. */
const DID_NOT_SAVE = "That did not save. Try again in a moment.";

/** Bookings come from the admin page, not the root layout, so guest details only load here. */
export function AdminDashboard({ bookings }: { bookings: Booking[] }) {
  const {
    locations,
    sessions,
    configured,
    pending,
    seatsLeft,
    seatsTaken,
    locationById,
    upcoming,
    refundBooking,
    setSessionStatus,
    createSession,
  } = useBookings();

  const bookingsBySession = useMemo(() => {
    const map = new Map<string, Booking[]>();
    for (const booking of bookings) {
      map.set(booking.sessionId, [...(map.get(booking.sessionId) ?? []), booking]);
    }
    return map;
  }, [bookings]);

  const bookingsFor = useCallback(
    (sessionId: string) => bookingsBySession.get(sessionId) ?? [],
    [bookingsBySession],
  );

  const today = useMemo(() => nzToday(), []);
  const lastDay = addDays(today, DAYS_AHEAD - 1);

  const [view, setView] = useState<View>("upcoming");
  const [locationFilter, setLocationFilter] = useState<LocationFilter>("all");
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);

  const visible = useMemo(
    () =>
      upcoming.filter(
        (session) => locationFilter === "all" || session.locationId === locationFilter,
      ),
    [upcoming, locationFilter],
  );

  /** Sessions in the next 30 days, grouped by date. */
  const byDay = useMemo(() => {
    const map = new Map<string, Session[]>();
    for (const session of visible) {
      if (session.date < today || session.date > lastDay) continue;
      map.set(session.date, [...(map.get(session.date) ?? []), session]);
    }
    return map;
  }, [visible, today, lastDay]);

  const stats = useMemo(() => {
    const ahead = [...byDay.values()].flat();
    const ids = new Set(ahead.map((s) => s.id));
    const capacity = ahead
      .filter((s) => s.status === "open")
      .reduce((sum, s) => sum + s.capacity, 0);
    const sold = bookings
      .filter((b) => b.status === "confirmed" && ids.has(b.sessionId))
      .reduce((sum, b) => sum + b.seats, 0);
    return {
      sessions: ahead.length,
      sold,
      revenue: sold * PRICE_PER_SEAT,
      fill: capacity === 0 ? 0 : Math.round((sold / capacity) * 100),
    };
  }, [byDay, bookings]);

  // Open on today, or the first day that has a session on it.
  const firstBusyDay = [...byDay.keys()].sort()[0] ?? today;
  const day = selectedDay ?? (byDay.has(today) ? today : firstBusyDay);
  const daySessions = byDay.get(day) ?? [];

  /** Past sessions that had anyone booked, most recent first. */
  const pastRows = useMemo(
    () =>
      visible
        .filter((session) => session.date < today && bookingsFor(session.id).length > 0)
        .reverse(),
    [visible, today, bookingsFor],
  );

  // The grid starts on the Monday of this week so the columns line up.
  const gridStart = addDays(today, 1 - isoWeekday(today));
  const gridDays: string[] = [];
  for (let date = gridStart; date <= lastDay || isoWeekday(date) !== 1; date = addDays(date, 1)) {
    gridDays.push(date);
  }

  const rowProps = {
    locationById,
    seatsLeft,
    seatsTaken,
    bookingsFor,
    refundBooking,
    setSessionStatus,
  };

  return (
    <div className="shell pb-28 lg:pb-36">
      {!configured && (
        <p
          role="status"
          className="mt-8 rounded-2xl border border-clay bg-linen/60 p-5 text-sm text-stone"
        >
          Supabase is not configured, so this is the seed roster and nothing you change here will
          save. Add your project keys to <code>.env.local</code> and restart the dev server.
        </p>
      )}

      <section
        aria-label="Next 30 days at a glance"
        className="-mt-14 grid gap-px overflow-hidden rounded-3xl border border-clay bg-clay sm:grid-cols-2 lg:grid-cols-4"
      >
        <Stat label="Sessions, next 30 days" value={String(stats.sessions)} />
        <Stat label="Seats booked" value={String(stats.sold)} />
        <Stat label="Revenue booked" value={formatPrice(stats.revenue)} />
        <Stat label="Seats filled" value={`${stats.fill}%`} />
      </section>

      <section className="mt-14">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="flex rounded-full border border-clay p-1" role="tablist">
            {(
              [
                { id: "upcoming", label: "Next 30 days" },
                { id: "past", label: "Past" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={view === tab.id}
                onClick={() => {
                  setView(tab.id);
                  setExpanded(null);
                }}
                className={cn(
                  "rounded-full px-5 py-2 text-sm transition-colors",
                  view === tab.id ? "bg-ink text-bone" : "text-stone hover:text-ink",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="admin-location" className="sr-only">
              Location
            </label>
            <select
              id="admin-location"
              value={locationFilter}
              onChange={(event) => setLocationFilter(event.target.value as LocationFilter)}
              className="rounded-full border border-clay bg-bone px-4 py-2.5 text-sm text-ink transition-colors hover:border-stone"
            >
              <option value="all">All locations</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowNew((open) => !open)}
              aria-expanded={showNew}
              className="inline-flex items-center gap-2 rounded-full bg-ember-700 px-5 py-2.5 text-sm font-medium text-bone transition-colors hover:bg-ember-600"
            >
              <Plus className="size-4" strokeWidth={1.75} aria-hidden />
              New session
            </button>
            <button
              type="button"
              onClick={() => signOut()}
              className="inline-flex items-center gap-2 rounded-full border border-clay px-5 py-2.5 text-sm text-stone transition-colors hover:border-stone hover:text-ink"
            >
              <LogOut className="size-4" strokeWidth={1.75} aria-hidden />
              Sign out
            </button>
          </div>
        </div>

        {showNew && (
          <NewSessionForm
            locations={locations}
            onCreate={createSession}
            onDone={() => setShowNew(false)}
            existing={sessions}
          />
        )}

        {view === "upcoming" ? (
          <>
            <div className="mt-10" aria-label="Calendar, next 30 days">
              <div className="grid grid-cols-7 gap-1.5 md:gap-2" aria-hidden>
                {WEEKDAYS.map((name) => (
                  <span
                    key={name}
                    className="pb-2 text-center text-[0.68rem] tracking-[0.12em] text-stone uppercase"
                  >
                    {name}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5 md:gap-2">
                {gridDays.map((date) => (
                  <DayCell
                    key={date}
                    date={date}
                    inRange={date >= today && date <= lastDay}
                    isToday={date === today}
                    selected={date === day}
                    sessions={byDay.get(date) ?? []}
                    seatsTaken={seatsTaken}
                    onSelect={() => {
                      setSelectedDay(date);
                      setExpanded(null);
                    }}
                  />
                ))}
              </div>
            </div>

            <div className="mt-12">
              <h2 className="font-display text-2xl font-light text-ink">
                {formatDate(day, { long: true })}
                {day === today && <span className="ml-3 text-base text-stone">Today</span>}
              </h2>
              <p className="mt-2 text-xs text-stone" aria-live="polite">
                {daySessions.length === 0
                  ? "No sessions on this day."
                  : `${daySessions.length} ${daySessions.length === 1 ? "session" : "sessions"}. Open one to see who is booked.`}
                {pending && " · saving…"}
              </p>

              <ul className="mt-4 border-t border-clay">
                {daySessions.map((session) => (
                  <SessionRow
                    key={session.id}
                    session={session}
                    open={expanded === session.id}
                    onToggle={() => setExpanded(expanded === session.id ? null : session.id)}
                    {...rowProps}
                  />
                ))}
              </ul>
            </div>
          </>
        ) : (
          <div className="mt-10">
            <p className="text-xs text-stone">
              {pastRows.length} past {pastRows.length === 1 ? "session" : "sessions"} with bookings
            </p>
            <ul className="mt-4 border-t border-clay">
              {pastRows.map((session) => (
                <SessionRow
                  key={session.id}
                  session={session}
                  open={expanded === session.id}
                  onToggle={() => setExpanded(expanded === session.id ? null : session.id)}
                  past
                  {...rowProps}
                />
              ))}
            </ul>
            {pastRows.length === 0 && (
              <p className="mt-8 rounded-2xl border border-dashed border-clay p-8 text-center text-sm text-stone">
                No past bookings yet.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function DayCell({
  date,
  inRange,
  isToday,
  selected,
  sessions,
  seatsTaken,
  onSelect,
}: {
  date: string;
  inRange: boolean;
  isToday: boolean;
  selected: boolean;
  sessions: Session[];
  seatsTaken: (sessionId: string) => number;
  onSelect: () => void;
}) {
  const dayNumber = Number(date.slice(8));
  const showMonth = dayNumber === 1 || isToday;
  const month = formatDate(date).split(" ").pop();

  if (!inRange) {
    return (
      <span
        aria-hidden
        className="aspect-square rounded-lg p-1.5 text-xs text-mist md:aspect-[4/3] md:p-3"
      >
        {dayNumber}
      </span>
    );
  }

  const open = sessions.filter((s) => s.status === "open");
  const capacity = open.reduce((sum, s) => sum + s.capacity, 0);
  const booked = sessions.reduce((sum, s) => sum + seatsTaken(s.id), 0);
  const fill = capacity === 0 ? 0 : booked / capacity;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`${formatDate(date, { long: true })}: ${
        sessions.length === 0 ? "no sessions" : `${booked} of ${capacity} seats booked`
      }`}
      className={cn(
        "flex aspect-square flex-col rounded-lg border p-1.5 text-left transition-colors md:aspect-[4/3] md:p-3",
        selected
          ? "border-ink bg-ink text-bone"
          : sessions.length
            ? "border-clay bg-linen/50 text-ink hover:border-stone"
            : "border-clay/60 text-stone hover:border-clay",
      )}
    >
      <span className="flex items-baseline gap-1 text-xs md:text-sm">
        <span className={cn(isToday && !selected && "text-ember-700 font-medium")}>{dayNumber}</span>
        {showMonth && (
          <span className={cn("hidden text-[0.65rem] uppercase sm:inline", selected ? "text-mist" : "text-stone")}>
            {month}
          </span>
        )}
      </span>

      {sessions.length > 0 && (
        <span className="mt-auto">
          <span
            className={cn(
              "block text-[0.65rem] tabular-nums md:text-xs",
              selected ? "text-mist" : booked > 0 ? "text-ink" : "text-stone",
            )}
          >
            {booked}/{capacity}
            <span className="hidden md:inline"> seats</span>
          </span>
          <span
            className={cn(
              "mt-1 hidden h-1 overflow-hidden rounded-full sm:block",
              selected ? "bg-bone/20" : "bg-clay",
            )}
          >
            <span
              className="block h-full rounded-full bg-ember-500"
              style={{ width: `${Math.round(fill * 100)}%` }}
            />
          </span>
        </span>
      )}
    </button>
  );
}

function SessionRow({
  session,
  open,
  onToggle,
  past = false,
  locationById,
  seatsLeft,
  seatsTaken,
  bookingsFor,
  refundBooking,
  setSessionStatus,
}: {
  session: Session;
  open: boolean;
  onToggle: () => void;
  past?: boolean;
  locationById: (id: string) => SaunaLocation | undefined;
  seatsLeft: (sessionId: string) => number;
  seatsTaken: (sessionId: string) => number;
  bookingsFor: (sessionId: string) => Booking[];
  refundBooking: (bookingId: string) => Promise<ActionResult<null>>;
  setSessionStatus: (sessionId: string, status: Session["status"]) => Promise<ActionResult<null>>;
}) {
  const location = locationById(session.locationId);
  const taken = seatsTaken(session.id);
  // Unpaid holds clutter the list; they lapse on their own.
  const sessionBookings = bookingsFor(session.id).filter((b) => b.status !== "pending");
  const confirmedBookings = sessionBookings.filter((b) => b.status === "confirmed");
  const confirmedSeats = confirmedBookings.reduce((sum, b) => sum + b.seats, 0);

  const place = location?.name ?? session.locationId;
  const when = `${formatDate(session.date, { long: true })}, ${formatTime(session.start)}`;

  const [refunding, setRefunding] = useState<Booking | null>(null);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function changeStatus(status: Session["status"]) {
    const result = await setSessionStatus(session.id, status).catch(() => null);
    return result?.ok ? null : (result?.error ?? DID_NOT_SAVE);
  }

  async function toggleStatus() {
    // Closing stops new bookings but leaves booked guests where they are, so
    // say that out loud before it happens.
    if (session.status === "open" && confirmedBookings.length > 0) {
      setConfirmingClose(true);
      return;
    }
    setToggling(true);
    setError(await changeStatus(session.status === "open" ? "closed" : "open"));
    setToggling(false);
  }

  return (
    <li className="border-b border-clay">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4 py-5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={`bookings-${session.id}`}
          // min-w-48 makes the seat badge and button wrap below on a phone
          // instead of squeezing the session name into a sliver.
          className="flex min-w-48 flex-1 items-center gap-4 text-left"
        >
          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-stone transition-transform duration-300",
              open && "rotate-180",
            )}
            strokeWidth={1.75}
            aria-hidden
          />
          <span className="min-w-0">
            <span className="block truncate font-display text-lg font-light text-ink">
              {location?.name ?? session.locationId}
            </span>
            <span className="mt-0.5 block text-xs text-stone">
              {past && `${formatDate(session.date, { long: true })} · `}
              {formatTime(session.start)} – {endTime(session.start)}
            </span>
          </span>
        </button>

        {!past && (
          <span className="flex items-center gap-4">
            <SeatBadge
              left={seatsLeft(session.id)}
              capacity={session.capacity}
              tone="light"
              closed={session.status === "closed"}
            />
            <button
              type="button"
              onClick={toggleStatus}
              disabled={toggling}
              className="inline-flex items-center gap-2 rounded-full border border-clay px-4 py-2 text-xs font-medium text-stone transition-colors hover:border-stone hover:text-ink disabled:opacity-60"
            >
              {session.status === "open" ? (
                <>
                  <Lock className="size-3.5" strokeWidth={1.75} aria-hidden />
                  Close bookings
                </>
              ) : (
                <>
                  <Unlock className="size-3.5" strokeWidth={1.75} aria-hidden />
                  Reopen bookings
                </>
              )}
            </button>
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="-mt-1 pb-5 text-xs text-red-700">
          {error}
        </p>
      )}

      {open && (
        <div id={`bookings-${session.id}`} className="pb-8">
          <p className="text-xs text-stone">
            {taken} of {session.capacity} seats taken · {sessionBookings.length}{" "}
            {sessionBookings.length === 1 ? "booking" : "bookings"}
          </p>

          {sessionBookings.length === 0 ? (
            <p className="mt-5 rounded-2xl border border-dashed border-clay p-6 text-sm text-stone">
              No bookings on this session yet.
            </p>
          ) : (
            <ul className="mt-5 grid gap-3 md:grid-cols-2">
              {sessionBookings.map((booking) => {
                const inactive = booking.status !== "confirmed";
                return (
                  <li
                    key={booking.id}
                    className={cn(
                      "flex items-start justify-between gap-5 rounded-2xl border border-clay bg-linen/40 p-5",
                      inactive && "opacity-60",
                    )}
                  >
                    <div className="min-w-0">
                      <p className={cn("truncate text-sm text-ink", inactive && "line-through")}>
                        {booking.name}
                      </p>
                      <p className="mt-1 truncate text-xs text-stone">{booking.email}</p>
                      <p className="mt-0.5 text-xs text-stone">{booking.phone}</p>
                      <p className="mt-2.5 text-xs tracking-[0.1em] text-ink uppercase">
                        {booking.reference} · {booking.seats}{" "}
                        {booking.seats === 1 ? "seat" : "seats"} ·{" "}
                        {formatPrice(booking.seats * PRICE_PER_SEAT)}
                      </p>
                    </div>

                    {inactive ? (
                      <span className="shrink-0 rounded-full border border-clay px-3 py-1 text-xs text-stone capitalize">
                        {booking.status}
                      </span>
                    ) : (
                      !past && (
                        <button
                          type="button"
                          onClick={() => setRefunding(booking)}
                          className="shrink-0 rounded-full border border-clay px-4 py-2 text-xs font-medium text-stone transition-colors hover:border-ember-700 hover:text-ink"
                        >
                          Refund
                        </button>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {refunding && (
        <ConfirmDialog
          title={`Refund ${refunding.name}?`}
          confirmLabel={`Refund ${formatPrice(refunding.seats * PRICE_PER_SEAT)}`}
          busyLabel="Refunding…"
          cancelLabel="Keep booking"
          onConfirm={async () => {
            const result = await refundBooking(refunding.id);
            return result.ok ? null : result.error;
          }}
          onClose={() => setRefunding(null)}
        >
          <p className="text-xs tracking-[0.1em] text-ink uppercase">
            {refunding.reference} · {refunding.seats} {refunding.seats === 1 ? "seat" : "seats"} ·{" "}
            {place}, {when}
          </p>
          <p>
            If they paid online, {formatPrice(refunding.seats * PRICE_PER_SEAT)} goes back to their
            card through Stripe. Either way the booking is marked refunded and the seat frees up.
          </p>
          <p>This cannot be undone, and they are not emailed about it.</p>
        </ConfirmDialog>
      )}

      {confirmingClose && (
        <ConfirmDialog
          title={`Close bookings for ${place}?`}
          confirmLabel="Close bookings"
          busyLabel="Closing…"
          cancelLabel="Keep open"
          onConfirm={() => changeStatus("closed")}
          onClose={() => setConfirmingClose(false)}
        >
          <p className="text-xs tracking-[0.1em] text-ink uppercase">{when}</p>
          <p>
            {confirmedBookings.length} {confirmedBookings.length === 1 ? "booking" : "bookings"} (
            {confirmedSeats} {confirmedSeats === 1 ? "seat" : "seats"}) stay on this session.
            Closing only stops new bookings. Booked guests are not emailed or refunded.
          </p>
          <p>To cancel the session, refund each guest first and let them know.</p>
        </ConfirmDialog>
      )}
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-bone p-7 md:p-8">
      <p className="font-display text-3xl font-extralight tabular-nums text-ink md:text-4xl">
        {value}
      </p>
      <p className="mt-3 text-xs tracking-[0.08em] text-stone uppercase">{label}</p>
    </div>
  );
}

function NewSessionForm({
  locations,
  onCreate,
  onDone,
  existing,
}: {
  locations: SaunaLocation[];
  onCreate: (input: {
    locationId: LocationId;
    date: string;
    start: string;
  }) => Promise<ActionResult<Session>>;
  onDone: () => void;
  existing: Session[];
}) {
  const [locationId, setLocationId] = useState<LocationId>(locations[0]?.id as LocationId);
  const [date, setDate] = useState("");
  const [start, setStart] = useState("");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!date || !start) {
      setMessage({ tone: "error", text: "Pick both a date and a start time." });
      return;
    }

    const result = await onCreate({ locationId, date, start });
    if (!result.ok) {
      setMessage({ tone: "error", text: result.error });
      return;
    }

    const name = locations.find((l) => l.id === locationId)?.name ?? locationId;
    setMessage({
      tone: "ok",
      text: `Added ${name} · ${formatDate(date)} · ${formatTime(start)} with ${SEATS_PER_SESSION} seats.`,
    });
    setDate("");
    setStart("");
  }

  return (
    <form
      onSubmit={submit}
      className="mt-8 rounded-3xl border border-clay bg-linen/50 p-7 md:p-9"
      aria-label="Add a session to the roster"
    >
      <div className="grid gap-5 md:grid-cols-3">
        <div>
          <label
            htmlFor="new-location"
            className="block text-xs tracking-[0.08em] text-stone uppercase"
          >
            Location
          </label>
          <select
            id="new-location"
            value={locationId}
            onChange={(event) => setLocationId(event.target.value as LocationId)}
            className="mt-2.5 w-full rounded-xl border border-clay bg-bone px-4 py-3 text-sm text-ink transition-colors hover:border-stone"
          >
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="new-date" className="block text-xs tracking-[0.08em] text-stone uppercase">
            Date
          </label>
          <input
            id="new-date"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="mt-2.5 w-full rounded-xl border border-clay bg-bone px-4 py-3 text-sm text-ink transition-colors hover:border-stone"
          />
        </div>

        <div>
          <label htmlFor="new-time" className="block text-xs tracking-[0.08em] text-stone uppercase">
            Start time
          </label>
          <input
            id="new-time"
            type="time"
            step={900}
            value={start}
            onChange={(event) => setStart(event.target.value)}
            className="mt-2.5 w-full rounded-xl border border-clay bg-bone px-4 py-3 text-sm text-ink transition-colors hover:border-stone"
          />
        </div>
      </div>

      <div className="mt-7 flex flex-wrap items-center gap-4">
        <button
          type="submit"
          className="rounded-full bg-ember-700 px-6 py-3 text-sm font-medium text-bone transition-colors hover:bg-ember-600"
        >
          Add to roster
        </button>
        <button
          type="button"
          onClick={onDone}
          className="text-sm text-stone underline decoration-clay underline-offset-8 transition-colors hover:text-ink"
        >
          Done
        </button>
        <span className="text-xs text-stone">{existing.length} sessions currently scheduled</span>
      </div>

      {message && (
        <p
          role="status"
          className={cn(
            "mt-5 text-xs",
            message.tone === "ok" ? "text-emerald-700" : "text-red-700",
          )}
        >
          {message.text}
        </p>
      )}
    </form>
  );
}
