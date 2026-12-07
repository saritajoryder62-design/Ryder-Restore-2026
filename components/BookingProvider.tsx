"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  startCheckout,
  createSession as createSessionAction,
  openDay as openDayAction,
  cancelBookingAsAdmin as cancelBookingAsAdminAction,
  moveBookingAsAdmin as moveBookingAsAdminAction,
  setSessionStatus as setSessionStatusAction,
  type ActionResult,
} from "@/app/actions";
import type { LocationId, SaunaLocation, Session } from "@/lib/data";
import { nzToday } from "@/lib/utils";

interface NewBooking {
  sessionId: string;
  name: string;
  email: string;
  phone: string;
  seats: number;
}

export interface BookingState {
  locations: SaunaLocation[];
  sessions: Session[];
  /** True once Supabase credentials are present; false while the seed roster stands in. */
  configured: boolean;
  /** A mutation is in flight or the server data is being refetched. */
  pending: boolean;
  locationById: (id: string) => SaunaLocation | undefined;
  /** Confirmed seats taken on a session. */
  seatsTaken: (sessionId: string) => number;
  seatsLeft: (sessionId: string) => number;
  sessionById: (sessionId: string) => Session | undefined;
  /** Every session, past ones included, soonest first. For the admin roster. */
  allSessions: Session[];
  /** Sessions from today (New Zealand time) on, soonest first. Never a past day. */
  upcoming: Session[];
  /** Holds the seats and returns the Stripe Checkout URL to send the guest to. */
  startCheckout: (booking: NewBooking) => Promise<ActionResult<{ url: string; reference: string }>>;
  cancelBookingAsAdmin: (
    bookingId: string,
    options: { refund: boolean; notify: boolean },
  ) => Promise<ActionResult<null>>;
  moveBookingAsAdmin: (
    bookingId: string,
    newSessionId: string,
    options: { notify: boolean },
  ) => Promise<ActionResult<null>>;
  setSessionStatus: (
    sessionId: string,
    status: Session["status"],
  ) => Promise<ActionResult<null>>;
  createSession: (input: {
    locationId: LocationId;
    date: string;
    start: string;
  }) => Promise<ActionResult<Session>>;
  /** Adds several sessions on one day; slots already there are skipped. */
  openDay: (input: {
    locationId: LocationId;
    date: string;
    starts: string[];
  }) => Promise<ActionResult<{ added: string[]; skipped: string[] }>>;
}

/** Exported for the /demo dashboard, which provides an in-memory roster instead. */
export const BookingContext = createContext<BookingState | null>(null);

function byWhen(a: Session, b: Session) {
  return `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`);
}

export interface BookingProviderProps {
  children: ReactNode;
  locations: SaunaLocation[];
  sessions: Session[];
  seatsTaken: Record<string, number>;
  configured: boolean;
}

/**
 * Holds the roster fetched on the server and routes every write through a
 * server action. Postgres owns the seat count, so nothing here tries to
 * second-guess it — after a mutation we just refetch. Guest details are not
 * held here: the pages that show them load them themselves.
 */
export function BookingProvider({
  children,
  locations,
  sessions,
  seatsTaken: taken,
  configured,
}: BookingProviderProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const refresh = useCallback(() => {
    startTransition(() => router.refresh());
  }, [router]);

  // Guests can move or cancel while the dashboard sits open in another tab.
  // Coming back to the tab reloads the roster, so the admin never acts on a
  // booking that has already changed ("That booking is no longer active").
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === "visible") refresh();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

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

  const allSessions = useMemo(() => [...sessions].sort(byWhen), [sessions]);
  // The roster holds past sessions too (the admin needs them). Dropping past
  // days here, not only after the clock has mounted, keeps them out of the
  // server-rendered HTML as well. Sessions that started earlier today are
  // still removed by the useNow() check in each component.
  const upcoming = useMemo(() => {
    const today = nzToday();
    return allSessions.filter((session) => session.date >= today);
  }, [allSessions]);

  const beginCheckout = useCallback(
    async (input: NewBooking) => {
      const result = await startCheckout(input);
      // The seats are held now, so everyone else should see them go.
      refresh();
      return result;
    },
    [refresh],
  );

  const cancelBookingAsAdmin = useCallback(
    async (bookingId: string, options: { refund: boolean; notify: boolean }) => {
      const result = await cancelBookingAsAdminAction(bookingId, options);
      refresh();
      return result;
    },
    [refresh],
  );

  const moveBookingAsAdmin = useCallback(
    async (bookingId: string, newSessionId: string, options: { notify: boolean }) => {
      const result = await moveBookingAsAdminAction(bookingId, newSessionId, options);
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

  const openDay = useCallback(
    async (input: { locationId: LocationId; date: string; starts: string[] }) => {
      const result = await openDayAction(input);
      refresh();
      return result;
    },
    [refresh],
  );

  const value = useMemo<BookingState>(
    () => ({
      locations,
      sessions,
      configured,
      pending,
      locationById: (id: string) => locationMap.get(id),
      seatsTaken,
      seatsLeft,
      sessionById: (id: string) => sessionMap.get(id),
      allSessions,
      upcoming,
      startCheckout: beginCheckout,
      cancelBookingAsAdmin,
      moveBookingAsAdmin,
      setSessionStatus,
      createSession,
      openDay,
    }),
    [
      locations,
      sessions,
      configured,
      pending,
      locationMap,
      seatsTaken,
      seatsLeft,
      sessionMap,
      allSessions,
      upcoming,
      beginCheckout,
      cancelBookingAsAdmin,
      moveBookingAsAdmin,
      setSessionStatus,
      createSession,
      openDay,
    ],
  );

  return <BookingContext.Provider value={value}>{children}</BookingContext.Provider>;
}

export function useBookings() {
  const context = useContext(BookingContext);
  if (!context) throw new Error("useBookings must be used inside <BookingProvider>");
  return context;
}
