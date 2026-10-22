"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, LogOut } from "lucide-react";
import { signOut } from "@/app/actions";
import { useBookings } from "@/components/BookingProvider";
import { PRICE_PER_SEAT, type Booking, type Session } from "@/lib/data";
import { cn, endTime, formatDate, formatPrice, formatTime, nzToday } from "@/lib/utils";

interface Row {
  booking: Booking;
  session: Session;
}

function manageHref(booking: Booking) {
  const params = new URLSearchParams({ reference: booking.reference, email: booking.email });
  return `/manage?${params.toString()}`;
}

/**
 * A signed-in guest's bookings. RLS already limits these to this guest's own
 * (or to everyone's, for the owner), so filtering by email here only keeps the
 * owner's personal view personal.
 */
export function MyBookings({ email, bookings }: { email: string; bookings: Booking[] }) {
  const router = useRouter();
  const { sessionById, locationById } = useBookings();
  const [signingOut, setSigningOut] = useState(false);

  const { upcoming, past } = useMemo(() => {
    const today = nzToday();
    const rows: Row[] = [];
    for (const booking of bookings) {
      // A pending booking is an unpaid hold — it is not the guest's yet.
      if (booking.email.toLowerCase() !== email || booking.status === "pending") continue;
      const session = sessionById(booking.sessionId);
      if (session) rows.push({ booking, session });
    }
    const when = (row: Row) => `${row.session.date}${row.session.start}`;
    return {
      upcoming: rows
        .filter((row) => row.booking.status === "confirmed" && row.session.date >= today)
        .sort((a, b) => when(a).localeCompare(when(b))),
      past: rows
        .filter((row) => !(row.booking.status === "confirmed" && row.session.date >= today))
        .sort((a, b) => when(b).localeCompare(when(a))),
    };
  }, [bookings, email, sessionById]);

  async function onSignOut() {
    setSigningOut(true);
    await signOut();
    router.refresh();
  }

  return (
    <div className="shell pb-28 lg:pb-36">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h2 className="font-display text-2xl font-light text-ink">Coming up</h2>
          <p className="mt-2 text-sm text-stone">Signed in as {email}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          disabled={signingOut}
          className="inline-flex items-center gap-2 rounded-full border border-clay px-5 py-2.5 text-sm text-stone transition-colors hover:border-stone hover:text-ink disabled:opacity-60"
        >
          <LogOut className="size-4" strokeWidth={1.75} aria-hidden />
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>

      {upcoming.length === 0 ? (
        <div className="mt-10 rounded-3xl border border-dashed border-clay p-10 text-center md:p-14">
          <p className="font-display text-xl font-light text-ink">Nothing booked yet.</p>
          <p className="mt-3 text-sm text-stone">The fire is lit most days of the week.</p>
          <Link
            href="/book#booking"
            className="mt-8 inline-flex rounded-full bg-ember-700 px-7 py-3.5 text-sm font-medium text-bone transition-colors hover:bg-ember-600"
          >
            Book a session
          </Link>
        </div>
      ) : (
        <ul className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {upcoming.map(({ booking, session }) => {
            const location = locationById(session.locationId);
            return (
              <li
                key={booking.id}
                className="flex flex-col overflow-hidden rounded-xl border border-clay bg-linen/40"
              >
                <div className="relative aspect-[16/10] bg-ink">
                  {location && (
                    <Image
                      src={location.image}
                      alt=""
                      fill
                      sizes="(min-width: 1024px) 30vw, (min-width: 768px) 46vw, 92vw"
                      className="object-cover opacity-90"
                    />
                  )}
                  <span className="absolute top-4 left-4 rounded-full bg-ink/70 px-3 py-1 text-[0.7rem] tracking-[0.14em] text-bone uppercase backdrop-blur-sm">
                    {booking.reference}
                  </span>
                </div>
                <div className="flex flex-1 flex-col p-6">
                  <p className="font-display text-xl font-light text-ink">
                    {location?.name ?? session.locationId}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-stone">
                    {formatDate(session.date, { long: true })} · {formatTime(session.start)} –{" "}
                    {endTime(session.start)} · {booking.seats}{" "}
                    {booking.seats === 1 ? "seat" : "seats"}
                  </p>
                  <Link
                    href={manageHref(booking)}
                    className="group mt-6 inline-flex items-center gap-2 self-start rounded-full border border-ink/20 px-5 py-2.5 text-sm text-ink transition-colors hover:border-ink"
                  >
                    Move or cancel
                    <ArrowRight
                      className="size-4 transition-transform duration-300 group-hover:translate-x-1"
                      strokeWidth={1.75}
                      aria-hidden
                    />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {past.length > 0 && (
        <section className="mt-20">
          <h2 className="font-display text-2xl font-light text-ink">Past and cancelled</h2>
          <ul className="mt-6 border-t border-clay">
            {past.map(({ booking, session }) => {
              const location = locationById(session.locationId);
              const active = booking.status === "confirmed";
              return (
                <li
                  key={booking.id}
                  className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-clay py-5"
                >
                  <span className="min-w-0">
                    <span className="block text-sm text-ink">
                      {location?.name ?? session.locationId} ·{" "}
                      {formatDate(session.date, { long: true })}, {formatTime(session.start)}
                    </span>
                    <span className="mt-1 block text-xs tracking-[0.1em] text-stone uppercase">
                      {booking.reference} · {booking.seats}{" "}
                      {booking.seats === 1 ? "seat" : "seats"} ·{" "}
                      {formatPrice(booking.seats * PRICE_PER_SEAT)}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs",
                      active ? "border-clay text-stone" : "border-stone/30 text-stone",
                    )}
                  >
                    {active ? "Past" : booking.status === "refunded" ? "Refunded" : "Cancelled"}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
