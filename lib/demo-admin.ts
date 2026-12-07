// Sample data for the admin dashboard demo at /demo //
// Everything here is made up: no real guest, booking or email. Dates are built
// around the day the page is loaded, so the demo never goes stale. The same
// date always gives the same data, so the server render and the browser agree.

import {
  LOCATIONS,
  PRICE_PER_SEAT,
  SEATS_PER_SESSION,
  type Booking,
  type LocationId,
  type Session,
} from "@/lib/data";
import type { BookingEvent } from "@/lib/booking-events";
import type { AgentQueue, AgentRun, EmailDraft, PrepTask } from "@/lib/agent/schemas";
import { guardedSummary, promiseProblems } from "@/lib/agent/draft-guard";
import { MODEL_SEPARATOR, summariseSpend, totalCostNzd, type CallUsage } from "@/lib/agent/pricing";
import { addDays, formatDate, formatTime, isoWeekday } from "@/lib/utils";

export interface DemoPost {
  platform: "instagram" | "facebook";
  caption: string;
  hashtags: string[];
  imageIdea: string;
}

export interface DemoContent {
  posts: DemoPost[];
  promoBlurb: string;
  checkBeforePosting: string;
}

export interface DemoContentDraft extends DemoContent {
  id: string;
  brief: string;
  platform: "instagram" | "facebook" | "both";
  imageUrl: string | null;
  status: "draft" | "posted";
  createdAt: string;
  postedAt: string | null;
}

export interface DemoAdminData {
  sessions: Session[];
  bookings: Booking[];
  events: BookingEvent[];
  agentQueue: AgentQueue;
  contentDrafts: DemoContentDraft[];
}

// Deterministic random numbers, so a given day always gives the same roster //
function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

function hash(input: string) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const FIRST_NAMES = [
  "Ana", "Marcus", "Hine", "Tom", "Priya", "Jules", "Kiri", "Sam", "Noa", "Elise",
  "Rangi", "Beth", "Cam", "Aroha", "Isaac", "Mia", "Tane", "Georgia", "Leo", "Whetu",
];
const LAST_NAMES = [
  "Whitiora", "Bell", "Ngata", "Fisher", "Raman", "Moreau", "Tahi", "Doyle",
  "Vermeer", "Kahu", "Sinclair", "Lowe", "Mahuta", "Grant", "Ihaka", "Boyd",
];

/** Which weekdays (1 = Monday) each location runs. */
const RUN_DAYS: Record<LocationId, number[]> = {
  ngakuru: [3, 6],
  hamurana: [2, 5, 7],
  pukehina: [4, 6],
};

/** How far back and ahead the sample roster reaches. */
const DAYS_BACK = 21;
const DAYS_AHEAD = 30;

export function sessionId(locationId: LocationId, date: string, start: string) {
  return `${locationId}-${date}-${start.replace(":", "")}`;
}

function location(id: LocationId) {
  return LOCATIONS.find((place) => place.id === id)!;
}

export function sessionLabel(session: Session) {
  return `${location(session.locationId).name} · ${formatDate(session.date)} · ${formatTime(session.start)}`;
}

function buildSessions(today: string): Session[] {
  const sessions: Session[] = [];
  for (let offset = -DAYS_BACK; offset < DAYS_AHEAD; offset++) {
    const date = addDays(today, offset);
    for (const place of LOCATIONS) {
      // Hamurana also runs today, so the day sheet always opens on something.
      const runs = RUN_DAYS[place.id].includes(isoWeekday(date)) || (offset === 0 && place.id === "hamurana");
      if (!runs) continue;
      for (const start of place.slots) {
        sessions.push({
          id: sessionId(place.id, date, start),
          locationId: place.id,
          date,
          start,
          capacity: SEATS_PER_SESSION,
          status: "open",
        });
      }
    }
  }
  // One closed session, to show what a closed slot looks like.
  const closable = sessions.find((session) => session.date > addDays(today, 5) && session.start < "12:00");
  if (closable) closable.status = "closed";
  return sessions;
}

function buildBookings(sessions: Session[], today: string): Booking[] {
  const bookings: Booking[] = [];
  for (const session of sessions) {
    if (session.status === "closed") continue;
    const next = rng(hash(session.id));
    const hour = Number(session.start.split(":")[0]);
    const peak = hour <= 7 || hour >= 17;
    // Later dates have sold less so far.
    const daysOut = Math.max(0, (Date.parse(session.date) - Date.parse(today)) / 86_400_000);
    const sellThrough = daysOut > 14 ? 0.45 : 1;
    const target = Math.min(SEATS_PER_SESSION, Math.floor(next() * (peak ? 9 : 6) * sellThrough));

    let filled = 0;
    let index = 0;
    while (filled < target) {
      const seats = Math.min(target - filled, 1 + Math.floor(next() * 3));
      const first = FIRST_NAMES[Math.floor(next() * FIRST_NAMES.length)];
      const last = LAST_NAMES[Math.floor(next() * LAST_NAMES.length)];
      bookings.push({
        id: `${session.id}-b${index}`,
        sessionId: session.id,
        name: `${first} ${last}`,
        email: `${first.toLowerCase()}.${last.toLowerCase()}@example.com`,
        phone: `021 ${String(100 + Math.floor(next() * 899))} ${String(1000 + Math.floor(next() * 8999))}`,
        seats,
        status: "confirmed",
        reference: `RR-${String(hash(`${session.id}-${index}`) % 100000).padStart(5, "0")}`,
        // Most guests pay online; the rest are walk-ins the owner added.
        paidOnline: next() < 0.85,
      });
      filled += seats;
      index++;
    }
  }
  return bookings;
}

/** A few cancellations and moves from the last fortnight, one refund still to decide. */
function buildEvents(sessions: Session[], bookings: Booking[], now: Date): BookingEvent[] {
  const past = (hoursAgo: number) => new Date(now.getTime() - hoursAgo * 3_600_000).toISOString();
  const upcoming = sessions.filter((session) => session.date >= now.toISOString().slice(0, 10));
  const pick = (index: number) => upcoming[Math.min(index, upcoming.length - 1)];
  const guest = (index: number) => bookings[(index * 7) % bookings.length];

  const events: BookingEvent[] = [
    {
      id: "demo-event-1",
      reference: "RR-40218",
      guestName: "Georgia Lowe",
      seats: 2,
      kind: "cancelled",
      actor: "guest",
      fromSessionId: pick(3).id,
      toSessionId: null,
      amountCents: 2 * PRICE_PER_SEAT * 100,
      refunded: false,
      refundPending: true,
      resolution: null,
      createdAt: past(5),
    },
    {
      id: "demo-event-2",
      reference: guest(1).reference,
      guestName: guest(1).name,
      seats: guest(1).seats,
      kind: "moved",
      actor: "guest",
      fromSessionId: pick(1).id,
      toSessionId: guest(1).sessionId,
      amountCents: null,
      refunded: false,
      refundPending: false,
      resolution: null,
      createdAt: past(30),
    },
    {
      id: "demo-event-3",
      reference: "RR-77301",
      guestName: "Leo Fisher",
      seats: 1,
      kind: "cancelled",
      actor: "guest",
      fromSessionId: pick(6).id,
      toSessionId: null,
      amountCents: PRICE_PER_SEAT * 100,
      refunded: true,
      refundPending: false,
      resolution: "refunded",
      createdAt: past(52),
    },
    {
      id: "demo-event-4",
      reference: guest(2).reference,
      guestName: guest(2).name,
      seats: guest(2).seats,
      kind: "moved",
      actor: "admin",
      fromSessionId: pick(2).id,
      toSessionId: guest(2).sessionId,
      amountCents: null,
      refunded: false,
      refundPending: false,
      resolution: null,
      createdAt: past(96),
    },
  ];
  return events;
}

function buildAgentQueue(sessions: Session[], bookings: Booking[], today: string, now: Date): AgentQueue {
  const iso = (hoursAgo: number) => new Date(now.getTime() - hoursAgo * 3_600_000).toISOString();
  const soon = sessions.filter((session) => session.date >= today && session.status === "open").slice(0, 3);
  const first = soon[0];
  const firstGuest = bookings.find((booking) => booking.sessionId === first?.id);
  const label = first ? sessionLabel(first) : "";

  const tasks: PrepTask[] = [
    {
      id: "demo-task-1",
      title: "Load firewood for three sessions",
      notes: "About three crates: one per session plus a spare for the wind off the lake.",
      priority: "high",
      status: "todo",
      sessionLabel: label,
    },
    {
      id: "demo-task-2",
      title: "Fill the water tank and löyly bucket",
      notes: "Top up from the depot before towing out.",
      priority: "normal",
      status: "todo",
      sessionLabel: label,
    },
    {
      id: "demo-task-3",
      title: "Check trailer lights, tyres and hitch",
      notes: "Two early starts in a row; check the night before.",
      priority: "normal",
      status: "done",
      sessionLabel: soon[1] ? sessionLabel(soon[1]) : "",
    },
    {
      id: "demo-task-4",
      title: "Bring spare towels for a first-timer group",
      notes: "A group of four booked together and mentioned it is their first sauna.",
      priority: "normal",
      status: "todo",
      sessionLabel: soon[2] ? sessionLabel(soon[2]) : "",
    },
  ];

  const firstName = firstGuest?.name.split(" ")[0] ?? "Ana";
  const drafts: EmailDraft[] = [
    {
      id: "demo-draft-1",
      customerName: firstGuest?.name ?? "Ana Whitiora",
      customerEmail: firstGuest?.email ?? "ana.whitiora@example.com",
      subject: "See you at the sauna",
      body: `Kia ora ${firstName},\n\nJust a quick note before your session on ${first ? formatDate(first.date, { long: true }) : "the day"} at ${first ? formatTime(first.start) : "the usual time"}. We meet at ${first ? location(first.locationId).meetPoint : "the meeting point"}.\n\nPlease arrive 10 minutes early, bring water and two towels, and avoid a big meal in the two hours before. There is no bathroom on site, so plan ahead.\n\nNgā mihi,\nRyder Restore`,
      summary: "Pre-arrival reminder for tomorrow's first session. Nothing to check.",
      isSynthetic: false,
      kind: "booking",
      sessionLabel: label,
      createdAt: iso(2),
    },
    {
      id: "demo-draft-2",
      customerName: "Hana Walker",
      customerEmail: "hana.walker@example.com",
      subject: "Re: Is it okay for beginners?",
      body: "Kia ora Hana,\n\nYes, beginners are welcome. The lower bench sits roughly 10 degrees cooler than the top, so you can start there and move up as you get used to the heat. Go at your own pace.\n\nNgā mihi,\nRyder Restore",
      summary: "Nervous first-timer asking whether the sauna suits beginners. Answered from the beginners fact.",
      isSynthetic: false,
      kind: "enquiry",
      sessionLabel: "",
      createdAt: iso(3),
    },
    {
      id: "demo-draft-3",
      customerName: "Olivia Brown",
      customerEmail: "olivia.brown@example.com",
      subject: "Re: Group booking for a hen party",
      body: `Kia ora Olivia,\n\nThanks for thinking of us for the hen party. Seats are $${PRICE_PER_SEAT} each and a session holds eight, so six of you fit in one session. Booking all eight seats closes it to everyone else if you would like it to yourselves.\n\nFor a group of six we can do 10% off the total.\n\nNgā mihi,\nRyder Restore`,
      // Shows the safety check: the model offered a discount only the owner can give.
      summary: guardedSummary(
        "Group of six asking for a discount. No group rate in the facts: confirm one before sending, or remove that line.",
        promiseProblems({
          kind: "enquiry",
          sourceId: "demo",
          subject: "",
          body: "For a group of six we can do 10% off the total.",
          summary: "",
        }),
      ),
      isSynthetic: false,
      kind: "enquiry",
      sessionLabel: "",
      createdAt: iso(26),
    },
    {
      id: "demo-draft-4",
      customerName: "Test Guest",
      customerEmail: "synthetic-check@example.com",
      subject: "Re: Parking at Pukehina",
      body: "Kia ora,\n\nYes, you can park at the meeting point: the grass reserve by the surf club on Pukehina Parade.\n\nNgā mihi,\nRyder Restore",
      summary: "Daily synthetic test enquiry. Sending it goes to the owner's own inbox.",
      isSynthetic: true,
      kind: "enquiry",
      sessionLabel: "",
      createdAt: iso(26),
    },
  ];

  // A month of daily runs: the table shows the newest five, the spend line all of
  // them. One run failed, and two were retried on the larger model.
  const monthOfRuns: AgentRun[] = Array.from({ length: 30 }, (_, index) => {
    const hoursAgo = index * 24;
    const failed = index === 3;
    const escalated = index === 2 || index === 17;
    const input = 4100 + ((index * 731) % 1900);
    const output = failed ? 0 : 900 + ((index * 389) % 700);
    const calls: CallUsage[] = [
      { model: "claude-haiku-5-5", inputTokens: input, outputTokens: output, cacheReadTokens: 0, cacheWriteTokens: 0 },
    ];
    if (escalated) calls.push({ ...calls[0], model: "claude-sonnet-5-5" });
    return {
      id: `demo-run-${index}`,
      source: index === 0 ? "manual" : "cron",
      model: calls.map((call) => call.model).join(MODEL_SEPARATOR),
      startedAt: iso(hoursAgo + 1),
      finishedAt: iso(hoursAgo + 1),
      inputTokens: failed ? 0 : input * calls.length,
      outputTokens: output * calls.length,
      estCostNzd: failed ? null : totalCostNzd(calls),
      tasksCreated: failed ? 0 : 2 + (index % 3),
      draftsCreated: failed ? 0 : 1 + (index % 2),
      outcome: failed ? "failed" : "ok",
      error: failed ? "The model did not answer in time. The next run picked the work up." : null,
    };
  });

  return {
    ready: true,
    notice: null,
    tasks,
    drafts,
    lastCheck: {
      status: "ok",
      createdAt: iso(1),
      checks: [
        { name: "Home page", result: "pass", detail: "200 in 182 ms" },
        { name: "Booking page", result: "pass", detail: "200 in 240 ms" },
        { name: "Database", result: "pass", detail: "Roster readable, 126 sessions" },
        { name: "Seat hold", result: "pass", detail: "Held and released one seat on a test booking" },
        { name: "Email", result: "pass", detail: "Mail transport accepted the test message" },
      ],
    },
    pageViews: {
      today: 38,
      last7Days: 412,
      last30Days: 1630,
      topPages: [
        { path: "/", views: 702 },
        { path: "/book", views: 488 },
        { path: "/book/confirmed", views: 214 },
        { path: "/manage", views: 96 },
        { path: "/terms", views: 71 },
      ],
    },
    approvals: { decided: 24, sentAsDrafted: 15, sentEdited: 7, dismissed: 2 },
    runs: monthOfRuns.slice(0, 5),
    spend: summariseSpend(monthOfRuns),
  };
}

function buildContentDrafts(now: Date): DemoContentDraft[] {
  const iso = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86_400_000).toISOString();
  return [
    {
      id: "demo-content-1",
      brief: "Sunrise sessions at Pukehina beach",
      platform: "both",
      posts: [
        {
          platform: "instagram",
          caption:
            "The sun comes up straight out of the sea at Pukehina, and you can watch it from the top bench. Three rounds of heat, a run into the surf between each, and breakfast tastes better after. 🌅",
          hashtags: ["#Pukehina", "#SaunaLife", "#BayOfPlenty", "#ColdPlunge"],
          imageIdea: "Steam lifting off the trailer roof with the sun just above the horizon.",
        },
      ],
      promoBlurb: `Sunrise sessions at Pukehina Beach: one hour, three rounds, $${PRICE_PER_SEAT} a seat.`,
      checkBeforePosting: "Check the sunrise session times for the dates you promote.",
      imageUrl: "/images/pukehina.jpg",
      status: "posted",
      createdAt: iso(9),
      postedAt: iso(8),
    },
    {
      id: "demo-content-2",
      brief: "Gift vouchers for Christmas",
      platform: "instagram",
      posts: [
        {
          platform: "instagram",
          caption:
            "Stuck for a present? A seat in a wood-fired sauna by the lake beats another pair of socks. Message us for a voucher.",
          hashtags: ["#Rotorua", "#GiftIdeas", "#Sauna"],
          imageIdea: "A hand-written voucher tucked into a rolled towel on the bench.",
        },
      ],
      promoBlurb: "Give a seat at the sauna this Christmas.",
      checkBeforePosting: "Gift vouchers are not in the business facts: confirm you sell them, and the price, before posting.",
      imageUrl: null,
      status: "draft",
      createdAt: iso(2),
      postedAt: null,
    },
  ];
}

/** The whole demo dashboard for one day. `now` is only used for timestamps. */
export function buildDemoAdmin(today: string, now: Date): DemoAdminData {
  const sessions = buildSessions(today);
  const bookings = buildBookings(sessions, today);
  return {
    sessions,
    bookings,
    events: buildEvents(sessions, bookings, now),
    agentQueue: buildAgentQueue(sessions, bookings, today, now),
    contentDrafts: buildContentDrafts(now),
  };
}

/** What "Run Daily Check & Triage" adds in the demo: one task and one new enquiry reply. */
export function demoTriageAdditions(now: Date): { task: PrepTask; draft: EmailDraft; run: AgentRun } {
  const stamp = now.getTime();
  return {
    task: {
      id: `demo-task-${stamp}`,
      title: "Pack the spare stove thermometer",
      notes: "The last check logged a slow climb to temperature; bring the spare to compare.",
      priority: "normal",
      status: "todo",
      sessionLabel: "",
    },
    draft: {
      id: `demo-draft-${stamp}`,
      customerName: "Tama Kahu",
      customerEmail: "tama.kahu@example.com",
      subject: "Re: What should I bring?",
      body: "Kia ora Tama,\n\nHere is what to bring:\n- Water, and drink plenty before you arrive.\n- Two towels: one to sit on, one for afterwards.\n\nPlease arrive 10 minutes early and avoid a big meal in the two hours before. There is no bathroom on site, so plan ahead.\n\nNgā mihi,\nRyder Restore",
      summary: "First-timer asking what to bring. Answered from the arrival notes. Nothing to check.",
      isSynthetic: false,
      kind: "enquiry",
      sessionLabel: "",
      createdAt: now.toISOString(),
    },
    run: {
      id: `demo-run-${stamp}`,
      source: "manual",
      model: "claude-haiku-5-5",
      startedAt: now.toISOString(),
      finishedAt: now.toISOString(),
      inputTokens: 4380,
      outputTokens: 1120,
      estCostNzd: totalCostNzd([
        { model: "claude-haiku-5-5", inputTokens: 4380, outputTokens: 1120, cacheReadTokens: 0, cacheWriteTokens: 0 },
      ]),
      tasksCreated: 1,
      draftsCreated: 1,
      outcome: "ok",
      error: null,
    },
  };
}

/** Content studio in the demo: a fixed template filled from the brief, no AI call. */
export function demoContent(brief: string, platform: "instagram" | "facebook" | "both", tone: string): DemoContent {
  const topic = brief.trim().replace(/[.!?]+$/, "");
  const opener =
    tone === "playful"
      ? "Warning: may cause an unreasonable love of cold water."
      : tone === "calm"
        ? "An hour of heat, quiet and cold water."
        : "Come and get warm with us.";
  const platforms: DemoPost["platform"][] = platform === "both" ? ["instagram", "facebook"] : [platform];
  return {
    posts: platforms.map((name) => ({
      platform: name,
      caption:
        name === "instagram"
          ? `${topic}. ${opener} Three rounds in a wood-fired sauna, a cold plunge between each, and eight seats facing each other. $${PRICE_PER_SEAT} a seat.`
          : `${topic}.\n\n${opener} Our wood-fired trailer sauna holds eight, and each session runs an hour: three rounds of heat with a cold plunge between. Seats are $${PRICE_PER_SEAT}. Book on our website.`,
      hashtags: name === "instagram" ? ["#Rotorua", "#SaunaLife", "#ColdPlunge"] : [],
      imageIdea: "The trailer at golden hour with steam coming off the roof.",
    })),
    promoBlurb: `${topic}: one hour, three rounds, $${PRICE_PER_SEAT} a seat.`,
    checkBeforePosting:
      "Demo: this is a fixed template filled from your brief, not a live AI draft. In the real dashboard Claude writes it and flags anything not in the business facts.",
  };
}
