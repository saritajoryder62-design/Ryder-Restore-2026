"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Lock, LogOut, Plus, Unlock } from "lucide-react";
import {
  PRICE_PER_SEAT,
  SEATS_PER_SESSION,
  type LocationId,
  type SaunaLocation,
  type Session,
} from "@/lib/data";
import { signOut } from "@/app/actions";
import type { ActionResult } from "@/app/actions";
import { cn, endTime, formatDate, formatPrice, formatTime } from "@/lib/utils";
import { useBookings } from "@/components/BookingProvider";
import { SeatBadge } from "@/components/SeatBadge";

type LocationFilter = LocationId | "all";
type StatusFilter = "all" | "open" | "low" | "full" | "closed";

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "open", label: "Seats free" },
  { id: "low", label: "Nearly full" },
  { id: "full", label: "Sold out" },
  { id: "closed", label: "Closed" },
];

export function AdminDashboard() {
  const {
    locations,
    sessions,
    bookings,
    configured,
    pending,
    seatsLeft,
    seatsTaken,
    bookingsFor,
    locationById,
    upcoming,
    refundBooking,
    setSessionStatus,
    createSession,
  } = useBookings();

  const [locationFilter, setLocationFilter] = useState<LocationFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);

  const stats = useMemo(() => {
    const capacity = sessions.reduce((sum, s) => sum + s.capacity, 0);
    const sold = bookings
      .filter((b) => b.status === "confirmed")
      .reduce((sum, b) => sum + b.seats, 0);
    const soldOut = sessions.filter(
      (s) => s.status === "open" && seatsLeft(s.id) === 0,
    ).length;
    return {
      sessions: sessions.length,
      sold,
      revenue: sold * PRICE_PER_SEAT,
      fill: capacity === 0 ? 0 : Math.round((sold / capacity) * 100),
      soldOut,
    };
  }, [sessions, bookings, seatsLeft]);

  const rows = useMemo(() => {
    return upcoming.filter((session) => {
      if (locationFilter !== "all" && session.locationId !== locationFilter) return false;
      const left = seatsLeft(session.id);
      switch (statusFilter) {
        case "open":
          return session.status === "open" && left > 2;
        case "low":
          return session.status === "open" && left > 0 && left <= 2;
        case "full":
          return session.status === "open" && left === 0;
        case "closed":
          return session.status === "closed";
        default:
          return true;
      }
    });
  }, [upcoming, locationFilter, statusFilter, seatsLeft]);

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

      <section aria-label="Roster at a glance" className="-mt-14 grid gap-px overflow-hidden rounded-3xl border border-clay bg-clay sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Sessions on the roster" value={String(stats.sessions)} />
        <Stat label="Seats sold" value={String(stats.sold)} />
        <Stat label="Revenue" value={formatPrice(stats.revenue)} />
        <Stat label="Roster filled" value={`${stats.fill}%`} hint={`${stats.soldOut} sold out`} />
      </section>

      <section className="mt-14">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h2 className="font-display text-2xl font-light text-ink">Sessions</h2>
            <p className="mt-2 text-sm text-stone">
              Close a slot to stop new bookings, or refund a guest to free their seats.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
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

        <div className="mt-10 flex flex-col gap-5 border-y border-clay py-5 lg:flex-row lg:items-center lg:justify-between">
          <Filter
            label="Location"
            value={locationFilter}
            onChange={(value) => setLocationFilter(value as LocationFilter)}
            options={[
              { id: "all", label: "All locations" },
              ...locations.map((l) => ({ id: l.id, label: l.name })),
            ]}
          />

          <div className="flex flex-wrap items-center gap-2">
            {STATUS_FILTERS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setStatusFilter(option.id)}
                aria-pressed={statusFilter === option.id}
                className={cn(
                  "rounded-full border px-4 py-2 text-xs font-medium transition-colors",
                  statusFilter === option.id
                    ? "border-ink bg-ink text-bone"
                    : "border-clay text-stone hover:border-stone hover:text-ink",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-5 text-xs text-stone" aria-live="polite">
          Showing {rows.length} of {sessions.length} sessions{pending && " · saving…"}
        </p>

        <ul className="mt-4">
          {rows.map((session) => {
            const location = locationById(session.locationId);
            const left = seatsLeft(session.id);
            const taken = seatsTaken(session.id);
            const isOpen = expanded === session.id;
            const sessionBookings = bookingsFor(session.id);

            return (
              <li key={session.id} className="border-b border-clay">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-4 py-5">
                  <button
                    type="button"
                    onClick={() => setExpanded(isOpen ? null : session.id)}
                    aria-expanded={isOpen}
                    aria-controls={`bookings-${session.id}`}
                    className="flex min-w-0 flex-1 items-center gap-4 text-left"
                  >
                    <ChevronDown
                      className={cn(
                        "size-4 shrink-0 text-stone transition-transform duration-300",
                        isOpen && "rotate-180",
                      )}
                      strokeWidth={1.75}
                      aria-hidden
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-display text-lg font-light text-ink">
                        {location?.name ?? session.locationId}
                      </span>
                      <span className="mt-0.5 block text-xs text-stone">
                        {formatDate(session.date, { long: true })} · {formatTime(session.start)} –{" "}
                        {endTime(session.start)}
                      </span>
                    </span>
                  </button>

                  <span className="flex items-center gap-4">
                    <SeatBadge
                      left={left}
                      capacity={session.capacity}
                      tone="light"
                      closed={session.status === "closed"}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setSessionStatus(session.id, session.status === "open" ? "closed" : "open")
                      }
                      className="inline-flex items-center gap-2 rounded-full border border-clay px-4 py-2 text-xs font-medium text-stone transition-colors hover:border-stone hover:text-ink"
                    >
                      {session.status === "open" ? (
                        <>
                          <Lock className="size-3.5" strokeWidth={1.75} aria-hidden />
                          Close
                        </>
                      ) : (
                        <>
                          <Unlock className="size-3.5" strokeWidth={1.75} aria-hidden />
                          Reopen
                        </>
                      )}
                    </button>
                  </span>
                </div>

                {isOpen && (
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
                          const refunded = booking.status === "refunded";
                          return (
                            <li
                              key={booking.id}
                              className={cn(
                                "flex items-start justify-between gap-5 rounded-2xl border border-clay bg-linen/40 p-5",
                                refunded && "opacity-60",
                              )}
                            >
                              <div className="min-w-0">
                                <p
                                  className={cn(
                                    "truncate text-sm text-ink",
                                    refunded && "line-through",
                                  )}
                                >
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

                              {refunded ? (
                                <span className="shrink-0 rounded-full border border-clay px-3 py-1 text-xs text-stone">
                                  Refunded
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => refundBooking(booking.id)}
                                  className="shrink-0 rounded-full border border-clay px-4 py-2 text-xs font-medium text-stone transition-colors hover:border-ember-700 hover:text-ink"
                                >
                                  Refund
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {rows.length === 0 && (
          <p className="mt-8 rounded-2xl border border-dashed border-clay p-8 text-center text-sm text-stone">
            No sessions match those filters.
          </p>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-bone p-7 md:p-8">
      <p className="font-display text-3xl font-extralight tabular-nums text-ink md:text-4xl">
        {value}
      </p>
      <p className="mt-3 text-xs tracking-[0.08em] text-stone uppercase">{label}</p>
      {hint && <p className="mt-1.5 text-xs text-red-700">{hint}</p>}
    </div>
  );
}

function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { id: string; label: string }[];
}) {
  return (
    <div className="flex items-center gap-3">
      <label htmlFor="admin-location" className="text-xs tracking-[0.08em] text-stone uppercase">
        {label}
      </label>
      <select
        id="admin-location"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="rounded-full border border-clay bg-bone px-4 py-2 text-sm text-ink transition-colors hover:border-stone"
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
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
