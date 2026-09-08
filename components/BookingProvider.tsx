"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  startCheckout,
  createSession as createSessionAction,
  refundBooking as refundBookingAction,
  setSessionStatus as setSessionStatusAction,
  type ActionResult,
} from "@/app/actions";
import type { Booking, LocationId, SaunaLocation, Session } from "@/lib/data";

interface NewBooking {
  sessionId: string;
  name: string;
  email: string;
  phone: string;
  seats: number;
}

interface BookingState {
  locations: SaunaLocation[];
  sessions: Session[];
  bookings: Booking[];
  /** True once Supabase credentials are present; false while the seed roster stands in. */
  configured: boolean;
  /** A mutation is in flight or the server data is being refetched. */
  pending: boolean;
  locationById: (id: string) => SaunaLocation | undefined;
  /** Confirmed seats taken on a session. */
  seatsTaken: (sessionId: string) => number;
  seatsLeft: (sessionId: string) => number;
  sessionById: (sessionId: string) => Session | undefined;
  bookingsFor: (sessionId: string) => Booking[];
  /** Every session, soonest first. */
  upcoming: Session[];
  /** Holds the seats and returns the Stripe Checkout URL to send the guest to. */
  startCheckout: (booking: NewBooking) => Promise<ActionResult<{ url: string; reference: string }>>;
  refundBooking: (bookingId: string) => Promise<ActionResult<null>>;
  setSessionStatus: (
    sessionId: string,
    status: Session["status"],
  ) => Promise<ActionResult<null>>;
  createSession: (input: {
    locationId: LocationId;
    date: string;
    start: string;
  }) => Promise<ActionResult<Session>>;
}

const BookingContext = createContext<BookingState | null>(null);

function byWhen(a: Session, b: Session) {
  return `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`);
}

export interface BookingProviderProps {
  children: ReactNode;
  locations: SaunaLocation[];
  sessions: Session[];
  seatsTaken: Record<string, number>;
  bookings: Booking[];
  configured: boolean;
}

/**
 * Holds the roster fetched on the server and routes every write through a
 * server action. Postgres owns the seat count, so nothing here tries to
 * second-guess it — after a mutation we just refetch.
 */
export function BookingProvider({
  children,
  locations,
  sessions,
  seatsTaken: taken,
  bookings,
  configured,
}: BookingProviderProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const refresh = useCallback(() => {
    startTransition(() => router.refresh());
  }, [router]);

  const sessionMap = useMemo(
    () => new Map<string, Session>(sessions.map((session) => [session.id, session])),
    [sessions],
  );

  const locationMap = useMemo(
    () => new Map<string, SaunaLocation>(locations.map((location) => [location.id, location])),
    [locations],
  );

  const seatsTaken = useCallback((sessionId: string) => taken[sessionId] ?? 0, [taken]);

  const seatsLeft = useCallback(
    (sessionId: string) => {
      const session = sessionMap.get(sessionId);
      if (!session || session.status === "closed") return 0;
      return Math.max(0, session.capacity - (taken[sessionId] ?? 0));
    },
    [sessionMap, taken],
  );

  const bookingsFor = useCallback(
    (sessionId: string) => bookings.filter((b) => b.sessionId === sessionId),
    [bookings],
  );

  const upcoming = useMemo(() => [...sessions].sort(byWhen), [sessions]);

  const beginCheckout = useCallback(
    async (input: NewBooking) => {
      const result = await startCheckout(input);
      // The seats are held now, so everyone else should see them go.
      refresh();
      return result;
    },
    [refresh],
  );

  const refundBooking = useCallback(
    async (bookingId: string) => {
      const result = await refundBookingAction(bookingId);
      refresh();
      return result;
    },
    [refresh],
  );

  const setSessionStatus = useCallback(
    async (sessionId: string, status: Session["status"]) => {
      const result = await setSessionStatusAction(sessionId, status);
      refresh();
      return result;
    },
    [refresh],
  );

  const createSession = useCallback(
    async (input: { locationId: LocationId; date: string; start: string }) => {
      const result = await createSessionAction(input);
      refresh();
      return result;
    },
    [refresh],
  );

  const value = useMemo<BookingState>(
    () => ({
      locations,
      sessions,
      bookings,
      configured,
      pending,
      locationById: (id: string) => locationMap.get(id),
      seatsTaken,
      seatsLeft,
      sessionById: (id: string) => sessionMap.get(id),
      bookingsFor,
      upcoming,
      startCheckout: beginCheckout,
      refundBooking,
      setSessionStatus,
      createSession,
    }),
    [
      locations,
      sessions,
      bookings,
      configured,
      pending,
      locationMap,
      seatsTaken,
      seatsLeft,
      sessionMap,
      bookingsFor,
      upcoming,
      beginCheckout,
      refundBooking,
      setSessionStatus,
      createSession,
    ],
  );

  return <BookingContext.Provider value={value}>{children}</BookingContext.Provider>;
}

export function useBookings() {
  const context = useContext(BookingContext);
  if (!context) throw new Error("useBookings must be used inside <BookingProvider>");
  return context;
}
