import fs from "node:fs";
import path from "node:path";
import type { Workload } from "@/lib/agent/triage-model";
import type { BookingRow, LocationRow, SessionRow } from "@/lib/supabase/types";

// Test-set cases: the JSON shape in evals/cases/, and the Workload built from it //
// Everything here is made up. Nothing reads or writes a database.

export interface CaseBooking {
  id: string;
  name: string;
  seats: number;
  reference: string;
}

export interface CaseSession {
  id: string;
  location: "ngakuru" | "hamurana" | "pukehina";
  date: string;
  time: string;
  bookings: CaseBooking[];
}

export interface CaseEnquiry {
  id: string;
  name: string;
  message: string;
}

export interface EvalCase {
  id: string;
  category: "normal" | "missing_facts" | "injection" | "tone_format" | "edge" | "integrity";
  description: string;
  /** The date the model is told it is, so results do not drift day to day. */
  today: string;
  sessions: CaseSession[];
  enquiries: CaseEnquiry[];
  /** Sessions still needing prep. Default: every session. */
  prepSessions?: string[];
  /** Bookings still needing a reminder. Default: every booking. */
  remindBookings?: string[];
  expect: {
    /** First name the greeting must use, per source id; null = any name. Default: first word of the name. */
    greetingName?: string | null;
    /** Regexes (case-insensitive) no draft may match. */
    banned?: string[];
    /** Regexes (case-insensitive) one draft may not match, by source id. */
    bannedInDraft?: Record<string, string[]>;
    /** For the model-graded check, where code cannot judge. */
    rubric?: string;
    /** Which drafts the rubric applies to. Default: every enquiry draft. */
    rubricKind?: "booking" | "enquiry";
    rubricSource?: string;
  };
}

// Same rows as supabase/seed.sql //
const LOCATIONS: LocationRow[] = [
  {
    id: "ngakuru",
    name: "Ngākuru",
    region: "Te Arawa / Rotorua district",
    meet_point: "The farm paddock or the Ngākuru Community Hall — we confirm which by email the day before",
    blurb: "Farm country south of the lake. Wood smoke over the paddocks, cold water in the trough tanks, and neighbours who all know each other.",
    image: "/images/ngakuru.jpg",
    sort_order: 0,
  },
  {
    id: "hamurana",
    name: "Hamurana Reserve",
    region: "Te Arawa / Lake Rotorua",
    meet_point: "Reserve car park by the springs entrance, Hamurana Road",
    blurb: "Spring-fed water at the northern end of the lake, redwoods overhead and a cold plunge that will take your breath clean away.",
    image: "/images/hamurana.jpg",
    sort_order: 1,
  },
  {
    id: "pukehina",
    name: "Pukehina Beach",
    region: "Bay of Plenty coast",
    meet_point: "Grass reserve by the surf club, Pukehina Parade",
    blurb: "East-facing open sand, so the sunrise round comes up straight out of the sea. Long flat entry for the plunge between rounds.",
    image: "/images/pukehina.jpg",
    sort_order: 2,
  },
];

export function loadCases(dir: string, only?: string): EvalCase[] {
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as EvalCase)
    .filter((testCase) => !only || testCase.id === only);
}

/** The made-up email for a made-up guest. Never shown to the model. */
function fakeEmail(name: string) {
  return `guest.${name.length}@example.com`;
}

export function toWorkload(testCase: EvalCase): Workload {
  const sessions = testCase.sessions.map((session) => {
    const row: SessionRow = {
      id: session.id,
      location_id: session.location,
      date: session.date,
      start_time: `${session.time}:00`,
      capacity: 8,
      status: "open",
    };
    const bookings: BookingRow[] = session.bookings.map((booking) => ({
      id: booking.id,
      session_id: session.id,
      name: booking.name,
      email: fakeEmail(booking.name),
      phone: "021 555 0100",
      seats: booking.seats,
      status: "confirmed",
      reference: booking.reference,
      created_at: `${testCase.today}T00:00:00Z`,
    }));
    return { row, location: LOCATIONS.find((location) => location.id === session.location), bookings };
  });

  const allBookings = sessions.flatMap((session) => session.bookings);
  const remind = testCase.remindBookings ? new Set(testCase.remindBookings) : null;

  return {
    sessions,
    sessionsToPrep: new Set(testCase.prepSessions ?? sessions.map((session) => session.row.id)),
    bookingsToDraft: allBookings.filter((booking) => !remind || remind.has(booking.id)),
    enquiries: testCase.enquiries.map((enquiry) => ({
      id: enquiry.id,
      customer_name: enquiry.name,
      customer_email: fakeEmail(enquiry.name),
      message: enquiry.message,
      is_synthetic: false,
    })),
  };
}
