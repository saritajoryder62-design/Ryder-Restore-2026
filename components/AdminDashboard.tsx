"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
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
import type { AgentQueue, PageViewStats } from "@/lib/agent/schemas";
import { AgentQueuePanel } from "@/components/AgentQueuePanel";
import { ContentStudio } from "@/components/ContentStudio";
import { BookingChangesPanel } from "@/components/BookingChangesPanel";
import { useBookings } from "@/components/BookingProvider";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SeatBadge } from "@/components/SeatBadge";

type LocationFilter = LocationId | "all";
type View = "upcoming" | "past";

/** How far ahead the calendar looks. */
const DAYS_AHEAD = 30;

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** How many "Coming up" cards sit above the calendar. */
const NEXT_UP = 4;

/** Active bookings first, then holds, then the ones that are gone. */
const STATUS_ORDER: Record<Booking["status"], number> = {
  confirmed: 0,
  pending: 1,
  cancelled: 2,
  refunded: 3,
};

/** For a server action that threw rather than returning an error. */
const DID_NOT_SAVE = "That did not save. Try again in a moment.";

type CancelBooking = (
  bookingId: string,
  options: { refund: boolean; notify: boolean },
) => Promise<ActionResult<null>>;

type MoveBooking = (
  bookingId: string,
  newSessionId: string,
  options: { notify: boolean },
) => Promise<ActionResult<null>>;

/** Bookings come from the admin page, not the root layout, so guest details only load here. */
export function AdminDashboard({
  bookings,
  agentQueue,
}: {
  bookings: Booking[];
  agentQueue: AgentQueue;
}) {
  const {
    locations,
    sessions,
    configured,
    pending,
    seatsLeft,
    seatsTaken,
    locationById,
    allSessions,
    cancelBookingAsAdmin,
    moveBookingAsAdmin,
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
  // Sessions the admin has opened or closed by hand. Anything not in here
  // falls back to its default: open when it has bookings on the day sheet.
  const [openState, setOpenState] = useState<Record<string, boolean>>({});
  const [showNew, setShowNew] = useState(false);
  const daySheetRef = useRef<HTMLDivElement>(null);

  const isOpen = (session: Session, byDefault: boolean) => openState[session.id] ?? byDefault;
  const toggle = (session: Session, open: boolean) =>
    setOpenState((state) => ({ ...state, [session.id]: !open }));

  const visible = useMemo(
    () =>
      allSessions.filter(
        (session) => locationFilter === "all" || session.locationId === locationFilter,
      ),
    [allSessions, locationFilter],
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

  const dayBookings = daySessions
    .flatMap((session) => bookingsFor(session.id))
    .filter((booking) => booking.status === "confirmed");
  const daySeats = dayBookings.reduce((sum, booking) => sum + booking.seats, 0);
  const dayCapacity = daySessions
    .filter((session) => session.status === "open")
    .reduce((sum, session) => sum + session.capacity, 0);

  /** The next few sessions still taking bookings, soonest first. */
  const nextOpen = useMemo(
    () =>
      visible.filter((session) => session.status === "open" && session.date >= today).slice(0, NEXT_UP),
    [visible, today],
  );

  function selectDay(date: string) {
    setSelectedDay(date);
    setOpenState({});
  }

  /** From a "Coming up" card: jump to its day with that session open. */
  function showSession(session: Session) {
    setSelectedDay(session.date);
    setOpenState({ [session.id]: true });
    daySheetRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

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
    sessions: allSessions,
    today,
    cancelBooking: cancelBookingAsAdmin,
    moveBooking: moveBookingAsAdmin,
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

      <SiteVisits stats={agentQueue.pageViews} />

      <AgentQueuePanel initial={agentQueue} />

      <BookingChangesPanel />

      <ContentStudio />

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
                  setOpenState({});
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
            {nextOpen.length > 0 && (
              <div className="mt-10">
                <h2 className="text-xs tracking-[0.12em] text-stone uppercase">Coming up</h2>
                <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {nextOpen.map((session) => {
                    const booked = bookingsFor(session.id).filter((b) => b.status === "confirmed");
                    return (
                      <li key={session.id}>
                        <button
                          type="button"
                          onClick={() => showSession(session)}
                          className="flex h-full w-full flex-col rounded-2xl border border-clay bg-linen/50 p-5 text-left transition-colors hover:border-stone"
                        >
                          <span className="truncate font-display text-lg font-light text-ink">
                            {locationById(session.locationId)?.name ?? session.locationId}
                          </span>
                          <span className="mt-1 text-xs text-stone">
                            {session.date === today ? "Today" : formatDate(session.date)} ·{" "}
                            {formatTime(session.start)}
                          </span>
                          <span className="mt-5 flex flex-wrap items-center justify-between gap-2">
                            <SeatBadge
                              left={seatsLeft(session.id)}
                              capacity={session.capacity}
                              tone="light"
                            />
                            <span className="text-xs text-stone">
                              {booked.length} {booked.length === 1 ? "booking" : "bookings"}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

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
                    onSelect={() => selectDay(date)}
                  />
                ))}
              </div>
            </div>

            <div ref={daySheetRef} className="mt-12 scroll-mt-28">
              <h2 className="font-display text-2xl font-light text-ink">
                {formatDate(day, { long: true })}
                {day === today && <span className="ml-3 text-base text-stone">Today</span>}
              </h2>
              <p className="mt-2 text-xs text-stone" aria-live="polite">
                {daySessions.length === 0
                  ? "No sessions on this day."
                  : [
                      `${daySessions.length} ${daySessions.length === 1 ? "session" : "sessions"}`,
                      `${dayBookings.length} ${dayBookings.length === 1 ? "booking" : "bookings"}`,
                      `${daySeats} of ${dayCapacity} seats booked`,
                      formatPrice(daySeats * PRICE_PER_SEAT),
                    ].join(" · ")}
                {pending && " · saving…"}
              </p>

              <ul className="mt-4 border-t border-clay">
                {daySessions.map((session) => {
                  const open = isOpen(session, bookingsFor(session.id).length > 0);
                  return (
                    <SessionRow
                      key={session.id}
                      session={session}
                      open={open}
                      onToggle={() => toggle(session, open)}
                      {...rowProps}
                    />
                  );
                })}
              </ul>
            </div>
          </>
        ) : (
          <div className="mt-10">
            <p className="text-xs text-stone">
              {pastRows.length} past {pastRows.length === 1 ? "session" : "sessions"} with bookings
            </p>
            <ul className="mt-4 border-t border-clay">
              {pastRows.map((session) => {
                const open = isOpen(session, false);
                return (
                  <SessionRow
                    key={session.id}
                    session={session}
                    open={open}
                    onToggle={() => toggle(session, open)}
                    past
                    {...rowProps}
                  />
                );
              })}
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
  sessions,
  today,
  cancelBooking,
  moveBooking,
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
  /** Every session, soonest first: where a booking can be moved to. */
  sessions: Session[];
  today: string;
  cancelBooking: CancelBooking;
  moveBooking: MoveBooking;
  setSessionStatus: (sessionId: string, status: Session["status"]) => Promise<ActionResult<null>>;
}) {
  const location = locationById(session.locationId);
  const taken = seatsTaken(session.id);
  // Unpaid holds stay on the list, greyed out, so a booking that was never
  // paid for does not look like it vanished.
  const sessionBookings = [...bookingsFor(session.id)].sort(
    (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status],
  );
  const confirmedBookings = sessionBookings.filter((b) => b.status === "confirmed");
  const confirmedSeats = confirmedBookings.reduce((sum, b) => sum + b.seats, 0);
  const inactiveCount = sessionBookings.length - confirmedBookings.length;

  const place = location?.name ?? session.locationId;
  const when = `${formatDate(session.date, { long: true })}, ${formatTime(session.start)}`;

  const [cancelling, setCancelling] = useState<Booking | null>(null);
  const [moving, setMoving] = useState<Booking | null>(null);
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
            {taken} of {session.capacity} seats taken · {confirmedBookings.length}{" "}
            {confirmedBookings.length === 1 ? "booking" : "bookings"}
            {inactiveCount > 0 && ` · ${inactiveCount} not active`}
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
                      "rounded-2xl border border-clay bg-linen/40 p-5",
                      inactive && "opacity-60",
                    )}
                  >
                    <div className="flex items-start justify-between gap-5">
                      <div className="min-w-0">
                        <p className={cn("truncate text-sm text-ink", inactive && "line-through")}>
                          {booking.name}
                        </p>
                        <a
                          href={`mailto:${booking.email}`}
                          className="mt-1 block truncate text-xs text-stone transition-colors hover:text-ink"
                        >
                          {booking.email}
                        </a>
                        <a
                          href={`tel:${booking.phone.replace(/\s+/g, "")}`}
                          className="mt-0.5 block text-xs text-stone transition-colors hover:text-ink"
                        >
                          {booking.phone}
                        </a>
                        <p className="mt-2.5 text-xs tracking-[0.1em] text-ink uppercase">
                          {booking.reference} · {booking.seats}{" "}
                          {booking.seats === 1 ? "seat" : "seats"} ·{" "}
                          {formatPrice(booking.seats * PRICE_PER_SEAT)}
                        </p>
                        {!inactive && (
                          <p className="mt-1 text-xs text-stone">
                            {booking.paidOnline ? "Paid online" : "Not paid online"}
                          </p>
                        )}
                      </div>

                      {inactive && (
                        <span className="shrink-0 rounded-full border border-clay px-3 py-1 text-xs text-stone capitalize">
                          {statusLabel(booking)}
                        </span>
                      )}
                    </div>

                    {!inactive && !past && (
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setMoving(booking)}
                          className="rounded-full border border-clay px-4 py-2 text-xs font-medium text-stone transition-colors hover:border-stone hover:text-ink"
                        >
                          Move
                        </button>
                        <button
                          type="button"
                          onClick={() => setCancelling(booking)}
                          className="rounded-full border border-clay px-4 py-2 text-xs font-medium text-stone transition-colors hover:border-ember-700 hover:text-ink"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {cancelling && (
        <CancelBookingDialog
          booking={cancelling}
          where={`${place}, ${when}`}
          onCancel={(options) => cancelBooking(cancelling.id, options)}
          onClose={() => setCancelling(null)}
        />
      )}

      {moving && (
        <MoveBookingDialog
          booking={moving}
          where={`${place}, ${when}`}
          sessions={sessions}
          today={today}
          seatsLeft={seatsLeft}
          locationById={locationById}
          onMove={(sessionId, options) => moveBooking(moving.id, sessionId, options)}
          onClose={() => setMoving(null)}
        />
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
          <p>
            To cancel the session, cancel or move each guest first. You can refund and email them
            from there.
          </p>
        </ConfirmDialog>
      )}
    </li>
  );
}

/** "Paying now" while a hold is live, "Not paid" once it has lapsed. */
function statusLabel(booking: Booking) {
  if (booking.status !== "pending") return booking.status;
  const live = booking.holdExpiresAt && Date.parse(booking.holdExpiresAt) > Date.now();
  return live ? "Paying now" : "Not paid";
}

function CancelBookingDialog({
  booking,
  where,
  onCancel,
  onClose,
}: {
  booking: Booking;
  where: string;
  onCancel: (options: { refund: boolean; notify: boolean }) => Promise<ActionResult<null>>;
  onClose: () => void;
}) {
  const amount = formatPrice(booking.seats * PRICE_PER_SEAT);
  // No default when there is money to give back: the admin has to choose.
  const [refund, setRefund] = useState<boolean | null>(booking.paidOnline ? null : false);
  const [notify, setNotify] = useState(true);
  const radioName = useId();

  return (
    <ConfirmDialog
      title={`Cancel ${booking.name}'s booking?`}
      confirmLabel={refund ? `Cancel and refund ${amount}` : "Cancel booking"}
      busyLabel="Cancelling…"
      cancelLabel="Keep booking"
      onConfirm={async () => {
        if (refund === null) return "Choose whether to refund them first.";
        const result = await onCancel({ refund, notify });
        return result.ok ? null : result.error;
      }}
      onClose={onClose}
    >
      <p className="text-xs tracking-[0.1em] text-ink uppercase">
        {booking.reference} · {booking.seats} {booking.seats === 1 ? "seat" : "seats"} · {where}
      </p>

      {booking.paidOnline ? (
        <fieldset className="space-y-2.5">
          <legend className="mb-2.5 text-ink">Refund their payment?</legend>
          <label className="flex items-center gap-3">
            <input
              type="radio"
              name={radioName}
              checked={refund === true}
              onChange={() => setRefund(true)}
              className="size-4 accent-ember-700"
            />
            Yes, refund {amount} to their card
          </label>
          <label className="flex items-center gap-3">
            <input
              type="radio"
              name={radioName}
              checked={refund === false}
              onChange={() => setRefund(false)}
              className="size-4 accent-ember-700"
            />
            No, keep the payment
          </label>
        </fieldset>
      ) : (
        <p>They did not pay online, so there is nothing to refund through Stripe.</p>
      )}

      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          checked={notify}
          onChange={(event) => setNotify(event.target.checked)}
          className="size-4 accent-ember-700"
        />
        Email {booking.name} to let them know
      </label>

      <p>The seats free up straight away. This cannot be undone.</p>
    </ConfirmDialog>
  );
}

function MoveBookingDialog({
  booking,
  where,
  sessions,
  today,
  seatsLeft,
  locationById,
  onMove,
  onClose,
}: {
  booking: Booking;
  where: string;
  sessions: Session[];
  today: string;
  seatsLeft: (sessionId: string) => number;
  locationById: (id: string) => SaunaLocation | undefined;
  onMove: (sessionId: string, options: { notify: boolean }) => Promise<ActionResult<null>>;
  onClose: () => void;
}) {
  const [target, setTarget] = useState("");
  const [notify, setNotify] = useState(true);
  const selectId = useId();

  const current = sessions.find((s) => s.id === booking.sessionId);

  // Open sessions with room for the whole booking, grouped by location with
  // the one they are booked at first.
  const groups = useMemo(() => {
    const map = new Map<string, Session[]>();
    for (const session of sessions) {
      if (session.id === booking.sessionId || session.status !== "open") continue;
      if (session.date < today || seatsLeft(session.id) < booking.seats) continue;
      map.set(session.locationId, [...(map.get(session.locationId) ?? []), session]);
    }
    return [...map.entries()].sort(
      ([a], [b]) => Number(b === current?.locationId) - Number(a === current?.locationId),
    );
  }, [sessions, booking, today, seatsLeft, current?.locationId]);

  return (
    <ConfirmDialog
      title={`Move ${booking.name}?`}
      confirmLabel="Move booking"
      busyLabel="Moving…"
      cancelLabel="Keep as is"
      onConfirm={async () => {
        if (!target) return "Pick the session to move them to.";
        const result = await onMove(target, { notify });
        return result.ok ? null : result.error;
      }}
      onClose={onClose}
    >
      <p className="text-xs tracking-[0.1em] text-ink uppercase">
        {booking.reference} · {booking.seats} {booking.seats === 1 ? "seat" : "seats"} · now{" "}
        {where}
      </p>

      {groups.length === 0 ? (
        <p>
          No other open session has {booking.seats} free {booking.seats === 1 ? "seat" : "seats"}.
          Add a session first, then move them.
        </p>
      ) : (
        <div>
          <label htmlFor={selectId} className="block text-xs tracking-[0.08em] text-stone uppercase">
            Move to
          </label>
          <select
            id={selectId}
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            className="mt-2.5 w-full rounded-xl border border-clay bg-bone px-4 py-3 text-sm text-ink transition-colors hover:border-stone"
          >
            <option value="">Choose a session</option>
            {groups.map(([locationId, list]) => (
              <optgroup key={locationId} label={locationById(locationId)?.name ?? locationId}>
                {list.map((session) => (
                  <option key={session.id} value={session.id}>
                    {formatDate(session.date)} · {formatTime(session.start)} ·{" "}
                    {seatsLeft(session.id)} left
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      )}

      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          checked={notify}
          onChange={(event) => setNotify(event.target.checked)}
          className="size-4 accent-ember-700"
        />
        Email {booking.name} the new time
      </label>

      <p>Their payment stays as it is, and the reference does not change.</p>
    </ConfirmDialog>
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

// Friendly names for the public pages that are counted //
const PAGE_NAMES: Record<string, string> = {
  "/": "Home",
  "/book": "Book a session",
  "/book/confirmed": "Booking confirmed",
  "/manage": "Manage booking",
  "/account": "My bookings",
  "/privacy": "Privacy",
  "/terms": "Terms",
};

function SiteVisits({ stats }: { stats: PageViewStats | null }) {
  return (
    <section aria-labelledby="site-visits-heading" className="mt-14">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h2 id="site-visits-heading" className="font-display text-2xl font-light text-ink">
          Site visits
        </h2>
        <p className="text-xs text-stone">Page views on the public site, New Zealand time</p>
      </div>

      {!stats ? (
        <p className="mt-6 rounded-2xl border border-dashed border-clay p-5 text-sm text-stone">
          Visits are not being counted yet. Run supabase/migrations/page_views.sql in Supabase.
        </p>
      ) : (
        <div className="mt-6 grid grid-cols-3 gap-px overflow-hidden rounded-3xl border border-clay bg-clay lg:grid-cols-[repeat(3,1fr)_1.6fr]">
          <Stat label="Today" value={String(stats.today)} />
          <Stat label="Last 7 days" value={String(stats.last7Days)} />
          <Stat label="Last 30 days" value={String(stats.last30Days)} />

          <div className="col-span-3 bg-bone p-7 md:p-8 lg:col-span-1">
            <p className="text-xs tracking-[0.08em] text-stone uppercase">Most visited, 30 days</p>
            {stats.topPages.length === 0 ? (
              <p className="mt-4 text-sm text-stone">No visits yet.</p>
            ) : (
              <ol className="mt-4 space-y-2.5">
                {stats.topPages.map((page) => (
                  <li key={page.path} className="flex items-baseline justify-between gap-4 text-sm">
                    <span className="truncate text-ink">{PAGE_NAMES[page.path] ?? page.path}</span>
                    <span className="tabular-nums text-stone">{page.views}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </section>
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
