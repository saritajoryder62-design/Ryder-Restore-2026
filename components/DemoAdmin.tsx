"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/app/actions";
import { AdminDashboard } from "@/components/AdminDashboard";
import { AdminApiContext, type AdminApi } from "@/components/AdminApi";
import { BookingContext, type BookingState } from "@/components/BookingProvider";
import {
  LOCATIONS,
  PRICE_PER_SEAT,
  SEATS_PER_SESSION,
  type Booking,
  type LocationId,
  type Session,
} from "@/lib/data";
import type { BookingEvent } from "@/lib/booking-events";
import type { AgentQueue } from "@/lib/agent/schemas";
import { summariseSpend, type SpendStats } from "@/lib/agent/pricing";
import {
  demoContent,
  demoTriageAdditions,
  sessionId,
  type DemoAdminData,
  type DemoContentDraft,
} from "@/lib/demo-admin";
import { nzToday } from "@/lib/utils";

// The admin dashboard on sample data, for anyone to try //
// The real <AdminDashboard> renders unchanged. Underneath it, the roster, the
// booking-change log, the AI queue and the content studio all run on in-memory
// copies of lib/demo-admin.ts, so every button works and nothing leaves the
// browser: no database, no Stripe, no email, no AI call. A reload starts over.

/** Long enough to see "Saving…" and "Running…", short enough not to annoy. */
const DELAY_MS = 350;
const AI_DELAY_MS = 1200;

function addSpend(a: SpendStats, b: SpendStats): SpendStats {
  return {
    runs: a.runs + b.runs,
    costNzd: Math.round((a.costNzd + b.costNzd) * 10_000) / 10_000,
    unpricedRuns: a.unpricedRuns + b.unpricedRuns,
    escalatedRuns: a.escalatedRuns + b.escalatedRuns,
  };
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function parseBody(init?: RequestInit): Record<string, unknown> {
  if (typeof init?.body !== "string") return {};
  try {
    return JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

const ok = <T,>(data: T): ActionResult<T> => ({ ok: true, data });
const fail = (error: string): ActionResult<never> => ({ ok: false, error });

function byWhen(a: Session, b: Session) {
  return `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`);
}

export function DemoAdmin({ initial }: { initial: DemoAdminData }) {
  const router = useRouter();
  const [sessions, setSessions] = useState<Session[]>(initial.sessions);
  const [bookings, setBookings] = useState<Booking[]>(initial.bookings);
  const [pending, setPending] = useState(false);

  // Read by the stand-in API, which must keep one identity across renders, so
  // the panels' load effects do not refire on every render.
  const sessionsRef = useRef(sessions);
  const bookingsRef = useRef(bookings);
  useEffect(() => {
    sessionsRef.current = sessions;
    bookingsRef.current = bookings;
  }, [sessions, bookings]);
  const events = useRef<BookingEvent[]>(initial.events);
  const agent = useRef<AgentQueue>(initial.agentQueue);
  const content = useRef<DemoContentDraft[]>(initial.contentDrafts);

  const seatsTakenMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const booking of bookings) {
      if (booking.status !== "confirmed") continue;
      map[booking.sessionId] = (map[booking.sessionId] ?? 0) + booking.seats;
    }
    return map;
  }, [bookings]);

  /** Runs a change the way the real provider does: busy, a short wait, then the new roster. */
  const save = useCallback(async <T,>(change: () => ActionResult<T>) => {
    setPending(true);
    await wait(DELAY_MS);
    const result = change();
    // A fresh array, as after router.refresh(), so the change log reloads too.
    setSessions((list) => [...list]);
    setPending(false);
    return result;
  }, []);

  const logEvent = useCallback((event: Omit<BookingEvent, "id" | "createdAt">) => {
    events.current = [
      { ...event, id: `demo-event-${Date.now()}`, createdAt: new Date().toISOString() },
      ...events.current,
    ];
  }, []);

  const seatsLeftNow = useCallback((id: string) => {
    const session = sessionsRef.current.find((item) => item.id === id);
    if (!session || session.status === "closed") return 0;
    const taken = bookingsRef.current
      .filter((booking) => booking.sessionId === id && booking.status === "confirmed")
      .reduce((sum, booking) => sum + booking.seats, 0);
    return session.capacity - taken;
  }, []);

  const roster = useMemo<BookingState>(() => {
    const sessionMap = new Map(sessions.map((session) => [session.id, session]));
    const allSessions = [...sessions].sort(byWhen);
    const today = nzToday();

    return {
      locations: LOCATIONS,
      sessions,
      configured: true,
      pending,
      locationById: (id) => LOCATIONS.find((place) => place.id === id),
      seatsTaken: (id) => seatsTakenMap[id] ?? 0,
      seatsLeft: (id) => {
        const session = sessionMap.get(id);
        if (!session || session.status === "closed") return 0;
        return Math.max(0, session.capacity - (seatsTakenMap[id] ?? 0));
      },
      sessionById: (id) => sessionMap.get(id),
      allSessions,
      upcoming: allSessions.filter((session) => session.date >= today),

      startCheckout: async () => fail("Online booking is switched off in the demo."),

      cancelBookingAsAdmin: (bookingId, options) =>
        save(() => {
          const booking = bookingsRef.current.find((item) => item.id === bookingId);
          if (!booking || booking.status !== "confirmed") return fail("That booking is no longer active.");
          const refunded = options.refund && booking.paidOnline === true;
          setBookings((list) =>
            list.map((item) =>
              item.id === bookingId ? { ...item, status: refunded ? "refunded" : "cancelled" } : item,
            ),
          );
          logEvent({
            reference: booking.reference,
            guestName: booking.name,
            seats: booking.seats,
            kind: "cancelled",
            actor: "admin",
            fromSessionId: booking.sessionId,
            toSessionId: null,
            amountCents: booking.paidOnline ? booking.seats * PRICE_PER_SEAT * 100 : null,
            refunded,
            refundPending: false,
            resolution: refunded ? "refunded" : null,
          });
          return ok(null);
        }),

      moveBookingAsAdmin: (bookingId, newSessionId) =>
        save(() => {
          const booking = bookingsRef.current.find((item) => item.id === bookingId);
          if (!booking || booking.status !== "confirmed") return fail("That booking is no longer active.");
          if (booking.sessionId === newSessionId) return fail("That is the session it is already on.");
          const left = seatsLeftNow(newSessionId);
          if (left < booking.seats) {
            return fail(`That session only has ${left} ${left === 1 ? "seat" : "seats"} left.`);
          }
          setBookings((list) =>
            list.map((item) => (item.id === bookingId ? { ...item, sessionId: newSessionId } : item)),
          );
          logEvent({
            reference: booking.reference,
            guestName: booking.name,
            seats: booking.seats,
            kind: "moved",
            actor: "admin",
            fromSessionId: booking.sessionId,
            toSessionId: newSessionId,
            amountCents: null,
            refunded: false,
            refundPending: false,
            resolution: null,
          });
          return ok(null);
        }),

      setSessionStatus: (id, status) =>
        save(() => {
          setSessions((list) => list.map((session) => (session.id === id ? { ...session, status } : session)));
          return ok(null);
        }),

      createSession: (input) =>
        save(() => {
          const id = sessionId(input.locationId, input.date, input.start);
          if (sessionsRef.current.some((session) => session.id === id)) {
            return fail("That slot is already on the roster.");
          }
          const session: Session = {
            id,
            locationId: input.locationId,
            date: input.date,
            start: input.start,
            capacity: SEATS_PER_SESSION,
            status: "open",
          };
          setSessions((list) => [...list, session]);
          return ok(session);
        }),

      openDay: (input: { locationId: LocationId; date: string; starts: string[] }) =>
        save(() => {
          if (input.date < nzToday()) return fail("That day has already gone.");
          const starts = [...new Set(input.starts)].sort();
          if (starts.length === 0) return fail("Pick at least one session time.");
          const existing = new Set(sessionsRef.current.map((session) => session.id));
          const added = starts.filter((start) => !existing.has(sessionId(input.locationId, input.date, start)));
          const skipped = starts.filter((start) => !added.includes(start));
          setSessions((list) => [
            ...list,
            ...added.map((start) => ({
              id: sessionId(input.locationId, input.date, start),
              locationId: input.locationId,
              date: input.date,
              start,
              capacity: SEATS_PER_SESSION,
              status: "open" as const,
            })),
          ]);
          return ok({ added, skipped });
        }),
    };
  }, [sessions, pending, seatsTakenMap, save, logEvent, seatsLeftNow]);

  // Stand-in for fetch() to /api/agent/* and the booking-change actions //
  const api = useMemo<AdminApi>(() => {
    async function demoFetch(url: string, init?: RequestInit): Promise<Response> {
      const method = (init?.method ?? "GET").toUpperCase();
      const body = parseBody(init);
      const queue = agent.current;

      if (url === "/api/agent/daily-triage" && method === "POST") {
        await wait(AI_DELAY_MS);
        const now = new Date();
        const added = demoTriageAdditions(now);
        const lastCheck = queue.lastCheck ? { ...queue.lastCheck, createdAt: now.toISOString() } : null;
        agent.current = {
          ...queue,
          tasks: [added.task, ...queue.tasks],
          drafts: [added.draft, ...queue.drafts],
          lastCheck,
          runs: [added.run, ...(queue.runs ?? [])].slice(0, 8),
          spend: queue.spend && addSpend(queue.spend, summariseSpend([added.run])),
        };
        return json({
          ok: true,
          health: lastCheck,
          triage: {
            ran: true,
            message: "Demo run: added 1 prep task and 1 draft from sample data. No AI was called.",
            sessionsConsidered: 3,
            bookingsConsidered: 9,
            enquiriesConsidered: 1,
            tasksCreated: 1,
            draftsCreated: 1,
          },
          queue: agent.current,
        });
      }

      if (url === "/api/agent/update-status" && method === "PATCH") {
        await wait(DELAY_MS);
        if (body.kind === "prep_task") {
          agent.current = {
            ...queue,
            tasks: queue.tasks.map((task) =>
              task.id === body.id ? { ...task, status: body.status === "done" ? "done" : "todo" } : task,
            ),
          };
        } else if (body.kind === "email_draft") {
          const dropped = queue.drafts.find((draft) => draft.id === body.id);
          agent.current = {
            ...queue,
            drafts: queue.drafts.filter((draft) => draft.id !== body.id),
            approvals:
              queue.approvals && dropped && !dropped.isSynthetic
                ? { ...queue.approvals, decided: queue.approvals.decided + 1, dismissed: queue.approvals.dismissed + 1 }
                : queue.approvals,
          };
        }
        return json({ ok: true });
      }

      if (url === "/api/agent/send-draft" && method === "POST") {
        await wait(DELAY_MS);
        const draft = queue.drafts.find((item) => item.id === body.draftId);
        if (!draft) return json({ ok: false, error: "That draft has already been handled." }, 404);
        const edited = draft.subject !== body.subject || draft.body !== body.body;
        agent.current = {
          ...queue,
          drafts: queue.drafts.filter((item) => item.id !== draft.id),
          approvals:
            queue.approvals && !draft.isSynthetic
              ? {
                  ...queue.approvals,
                  decided: queue.approvals.decided + 1,
                  sentAsDrafted: queue.approvals.sentAsDrafted + (edited ? 0 : 1),
                  sentEdited: queue.approvals.sentEdited + (edited ? 1 : 0),
                }
              : queue.approvals,
        };
        return json({ ok: true, sentTo: `${draft.customerEmail} (demo: nothing was sent)` });
      }

      if (url === "/api/agent/content" && method === "POST") {
        await wait(AI_DELAY_MS);
        const brief = String(body.brief ?? "");
        const platform = body.platform === "instagram" || body.platform === "facebook" ? body.platform : "both";
        return json({ ok: true, content: demoContent(brief, platform, String(body.tone ?? "warm")) });
      }

      if (url === "/api/agent/content-drafts") {
        if (method === "GET") return json({ ok: true, drafts: content.current });
        await wait(DELAY_MS);
        if (method === "POST") {
          const id = `demo-content-${Date.now()}`;
          const platform = body.platform === "instagram" || body.platform === "facebook" ? body.platform : "both";
          content.current = [
            {
              id,
              brief: String(body.brief ?? ""),
              platform,
              posts: (body.posts as DemoContentDraft["posts"]) ?? [],
              promoBlurb: String(body.promoBlurb ?? ""),
              checkBeforePosting: String(body.checkBeforePosting ?? ""),
              imageUrl: null,
              status: "draft",
              createdAt: new Date().toISOString(),
              postedAt: null,
            },
            ...content.current,
          ];
          return json({ ok: true, id });
        }
        if (method === "PATCH") {
          content.current = content.current.map((draft) =>
            draft.id === body.id
              ? {
                  ...draft,
                  status: body.status === "posted" ? "posted" : "draft",
                  postedAt: body.status === "posted" ? new Date().toISOString() : null,
                }
              : draft,
          );
          return json({ ok: true });
        }
      }

      if (url === "/api/agent/content-drafts/image" && method === "POST") {
        await wait(DELAY_MS);
        const form = init?.body instanceof FormData ? init.body : null;
        const file = form?.get("file");
        const id = form?.get("id");
        if (!(file instanceof File)) return json({ ok: false, error: "Choose a photo first." }, 400);
        // Shown from memory only; the file never leaves the browser.
        const imageUrl = URL.createObjectURL(file);
        content.current = content.current.map((draft) => (draft.id === id ? { ...draft, imageUrl } : draft));
        return json({ ok: true });
      }

      return json({ ok: false, error: "That is not available in the demo." }, 404);
    }

    return {
      demo: true,
      fetch: demoFetch,
      listBookingChanges: async () => ok(events.current),
      refundBookingChange: async (eventId: string) => {
        await wait(DELAY_MS);
        events.current = events.current.map((event) =>
          event.id === eventId ? { ...event, refunded: true, refundPending: false, resolution: "refunded" } : event,
        );
        return ok(null);
      },
      keepBookingPayment: async (eventId: string) => {
        await wait(DELAY_MS);
        events.current = events.current.map((event) =>
          event.id === eventId ? { ...event, refundPending: false, resolution: "kept" } : event,
        );
        return ok(null);
      },
      signOut: async () => {
        router.push("/admin/login");
        return ok(null);
      },
    };
  }, [router]);

  return (
    <AdminApiContext.Provider value={api}>
      <BookingContext.Provider value={roster}>
        <AdminDashboard bookings={bookings} agentQueue={initial.agentQueue} />
      </BookingContext.Provider>
    </AdminApiContext.Provider>
  );
}
