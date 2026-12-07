export const SEATS_PER_SESSION = 8;
export const PRICE_PER_SEAT = 35;
export const SESSION_LENGTH_MINUTES = 60;
/** Online booking for a session stops this many minutes before it starts. */
export const BOOKING_CUTOFF_MINUTES = 15;

/**
 * The cancellation policy, in one place. The booking form, the home page, the
 * FAQ, the terms page and the AI triage prompt all read it from here, so what
 * the site promises and what the AI tells customers cannot drift apart. It
 * matches the refund rule in app/actions.ts (isMoreThanADayAway).
 */
export const CANCELLATION_POLICY = {
  short:
    "Cancel more than 24 hours before for a full refund. Move to another session with room at no cost, up until yours starts.",
  long: "Cancel more than 24 hours before your session for a full refund. Inside 24 hours there is no automatic refund, but you can still move to another session with room, at no cost, up until your session starts.",
} as const;

/**
 * What a guest needs to know before they turn up. Shown on the confirmation
 * screen and repeated in the confirmation email, so it lives here rather than
 * being written out twice.
 */
export const ARRIVAL_NOTES = [
  "Arrive 10 minutes before your session starts.",
  "Bring water, and hydrate well before you get here.",
  "Avoid a large meal in the two hours before your sauna.",
  "Bring two towels — one to sit on, one for afterwards.",
  "There is no bathroom on site, so please plan ahead.",
];

/**
 * Whether first-timers are welcome (owner confirmed yes, 2026-12-07). The FAQ
 * and the AI triage prompt both read it from here.
 */
export const BEGINNERS =
  "Yes, beginners are welcome. The lower bench sits roughly 10 degrees cooler than the top, so first-timers can start there and move up as they get used to the heat.";

/**
 * Parking (owner confirmed, 2026-12-07). The FAQ and the AI triage prompt both
 * read it from here.
 */
export const PARKING = "Yes, you can park at the meeting point for every location.";

export type LocationId = "ngakuru" | "hamurana" | "pukehina";

export interface SaunaLocation {
  id: LocationId;
  name: string;
  region: string;
  meetPoint: string;
  blurb: string;
  image: string;
  dates: string[];
  slots: string[];
}

export interface Session {
  id: string;
  locationId: LocationId;
  date: string; // YYYY-MM-DD
  start: string; // HH:MM (24h)
  capacity: number;
  status: "open" | "closed";
}

export interface Booking {
  id: string;
  sessionId: string;
  name: string;
  email: string;
  phone: string;
  seats: number;
  status: "pending" | "confirmed" | "refunded" | "cancelled";
  reference: string;
  /** Admin roster only: paid through Stripe, so a refund can go back to the card. */
  paidOnline?: boolean;
  /** Admin roster only: when an unpaid hold lapses. */
  holdExpiresAt?: string | null;
}

export const LOCATIONS: SaunaLocation[] = [
  {
    id: "ngakuru",
    name: "Ngākuru",
    region: "Te Arawa / Rotorua district",
    meetPoint:
      "The farm paddock or the Ngākuru Community Hall — we confirm which by email the day before",
    blurb:
      "Farm country south of the lake. Wood smoke over the paddocks, cold water in the trough tanks, and neighbours who all know each other.",
    image: "/images/ngakuru.jpg",
    dates: ["2026-09-10", "2026-09-12", "2026-09-17", "2026-09-19"],
    slots: ["16:30", "17:45", "19:00"],
  },
  {
    id: "hamurana",
    name: "Hamurana Reserve",
    region: "Te Arawa / Lake Rotorua",
    meetPoint: "Reserve car park by the springs entrance, Hamurana Road",
    blurb:
      "Spring-fed water at the northern end of the lake, redwoods overhead and a cold plunge that will take your breath clean away.",
    image: "/images/hamurana.jpg",
    dates: ["2026-09-08", "2026-09-11", "2026-09-15", "2026-09-18"],
    slots: ["06:30", "07:45", "17:00"],
  },
  {
    id: "pukehina",
    name: "Pukehina Beach",
    region: "Bay of Plenty coast",
    meetPoint: "Grass reserve by the surf club, Pukehina Parade",
    blurb:
      "East-facing open sand, so the sunrise round comes up straight out of the sea. Long flat entry for the plunge between rounds.",
    image: "/images/pukehina.jpg",
    dates: ["2026-09-09", "2026-09-13", "2026-09-16", "2026-09-20"],
    slots: ["06:00", "07:15", "18:00"],
  },
];

export function getLocation(id: LocationId): SaunaLocation {
  const found = LOCATIONS.find((l) => l.id === id);
  if (!found) throw new Error(`Unknown location: ${id}`);
  return found;
}

/** Deterministic PRNG so server and client render identical seed data. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function hash(input: string) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const SEED_SESSIONS: Session[] = LOCATIONS.flatMap((location) =>
  location.dates.flatMap((date) =>
    location.slots.map((start) => ({
      id: `${location.id}-${date}-${start.replace(":", "")}`,
      locationId: location.id,
      date,
      start,
      capacity: SEATS_PER_SESSION,
      status: "open" as const,
    })),
  ),
);

const FIRST_NAMES = [
  "Ana", "Marcus", "Hine", "Tom", "Priya", "Jules", "Kiri", "Sam", "Noa", "Elise",
  "Rangi", "Beth", "Cam", "Aroha", "Isaac", "Mia", "Tane", "Georgia", "Leo", "Whetu",
  "Fern", "Josh", "Manaia", "Ruby", "Ollie", "Sione", "Ava", "Reuben",
];
const LAST_NAMES = [
  "Whitiora", "Bell", "Ngata", "Fisher", "Raman", "Moreau", "Tahi", "Doyle", "Park",
  "Vermeer", "Kahu", "Sinclair", "Lowe", "Peters", "Mahuta", "Grant", "Ihaka", "Boyd",
];

/** Occupancy that looks like a real week: evenings and sunrise sell out first. */
export const SEED_BOOKINGS: Booking[] = SEED_SESSIONS.flatMap((session) => {
  const next = rng(hash(session.id));
  const hour = Number(session.start.split(":")[0]);
  const peak = hour <= 7 || hour >= 17;
  const target = Math.min(
    SEATS_PER_SESSION,
    Math.floor(next() * (peak ? 9 : 6)),
  );

  const bookings: Booking[] = [];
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
      email: `${first.toLowerCase()}.${last.toLowerCase()}@example.co.nz`,
      phone: `021 ${String(100 + Math.floor(next() * 899))} ${String(1000 + Math.floor(next() * 8999))}`,
      seats,
      status: "confirmed",
      reference: `RR-${String(hash(`${session.id}-${index}`) % 100000).padStart(5, "0")}`,
    });
    filled += seats;
    index += 1;
  }
  return bookings;
});

export interface ExpectCard {
  title: string;
  summary: string;
  items: string[];
  image: string;
  /** Describes the photo for screen readers. */
  alt: string;
}

export const EXPECT_CARDS: ExpectCard[] = [
  {
    title: "Essential gear",
    summary: "Pack light. We supply the heat, the water and the firewood.",
    items: [
      "Two towels — one to sit on, one to dry off",
      "Swimwear (the sauna is a mixed, clothed space)",
      "A water bottle you can refill on site",
      "Jandals and a warm layer for after the plunge",
    ],
    image: "/images/sauna-interior.jpg",
    alt: "Inside the sauna: two tiers of timber benches, a stone-topped wood stove and a water bucket, with a curved window onto open grass",
  },
  {
    title: "The community vibe",
    summary: "Eight seats, one fire, strangers who leave as regulars.",
    items: [
      "Shared wood-fired heat held at 85°C – 95°C",
      "Maximum 8 people per one-hour session",
      "Löyly poured on the rocks every 10 minutes",
      "Phones stay in the basket by the door",
    ],
    image: "/images/community.jpg",
    alt: "Two guests on facing benches as steam rises from the stove, one ladling water onto the stones",
  },
  {
    title: "Arrive prepared",
    summary: "A calm start makes the hour work. Here's the rhythm.",
    items: [
      "Arrive 10 minutes early for the fire briefing",
      "Hydrate well beforehand — and skip a heavy meal",
      "Three rounds of heat with cold plunges between",
      "Rest 10 minutes after your last round before driving",
    ],
    image: "/images/steam-dawn.jpg",
    alt: "A swimmer up to his neck in cold water under a stormy dawn sky",
  },
];

export interface GalleryItem {
  src: string;
  caption: string;
  detail: string;
  span: string;
}

export const GALLERY: GalleryItem[] = [
  {
    src: "/images/sauna-exterior.jpg",
    caption: "The trailer",
    detail: "Cedar-clad, road-legal, parked wherever the water is",
    span: "md:col-span-4 md:row-span-2",
  },
  {
    src: "/images/sauna-interior.jpg",
    caption: "Bench layout",
    detail: "Two tiers, eight seats, room to lie back on the top bench",
    span: "md:col-span-2",
  },
  {
    src: "/images/firebox.jpg",
    caption: "The firebox",
    detail: "Manuka and pine, lit ninety minutes before your session",
    span: "md:col-span-2",
  },
  {
    src: "/images/beach-dusk.jpg",
    caption: "Pukehina, 6pm",
    detail: "Last session of the day, sea flat as glass",
    span: "md:col-span-2 md:row-span-2",
  },
  {
    src: "/images/steam-dawn.jpg",
    caption: "Cold plunge",
    detail: "Straight from 90°C into the sea, then back for round two",
    span: "md:col-span-2",
  },
  {
    src: "/images/community.jpg",
    caption: "Pop-up crew",
    detail: "Hamurana regulars after the sunrise round",
    span: "md:col-span-2",
  },
];

export const FAQS: { q: string; a: string }[] = [
  {
    q: "How hot does the sauna get?",
    a: "We hold the room between 85°C and 95°C on the top bench. The lower bench sits roughly 10 degrees cooler, so there is always somewhere comfortable to sit while you find your range.",
  },
  {
    q: "I've never done a sauna before. Is it okay for beginners?",
    a: BEGINNERS,
  },
  {
    q: "Do I need to book, or can I walk up?",
    a: "Book. Every session caps at eight seats and most sunrise and evening slots fill a few days out. If a slot shows seats remaining you can reserve it right up until the fire is lit.",
  },
  {
    q: "Is it a shared session?",
    a: "Yes — every session is a community sauna shared with up to seven other people. If you would rather have the trailer to yourself, book all eight seats and the session is closed to everyone else.",
  },
  {
    q: "Is there parking?",
    a: PARKING,
  },
  {
    q: "What if the weather turns?",
    a: "We run in rain, wind and cold — it is a wood-fired sauna, that is rather the point. We only cancel for genuine safety reasons, and if we do you are refunded in full within two working days.",
  },
  {
    q: "Can I change or cancel my booking?",
    a: CANCELLATION_POLICY.long,
  },
  {
    q: "Is it safe for everyone?",
    a: "Sauna is not advised during pregnancy, or with heart conditions, low blood pressure or acute illness without medical advice. Under-16s must be with a caregiver. If in doubt, talk to your GP first.",
  },
];

export interface WellbeingPillar {
  title: string;
  body: string;
}

/** Why we run the trailer — community first, heat second. */
export const WELLBEING_PILLARS: WellbeingPillar[] = [
  {
    title: "Company, not just heat",
    body: "Eight seats face each other for a reason. An hour beside a stranger with no screens between you does as much for a person as the temperature does.",
  },
  {
    title: "Recovery you can feel",
    body: "Heat, cold and rest in rotation leave most people loose, warm and sleeping better that night. Surf clubs and run groups book us after training for exactly that.",
  },
  {
    title: "Open to the whole coast",
    body: "No membership, no annual fee, no gym contract. One seat, one hour, and a roster that moves along the coast so the sauna comes to the neighbourhood.",
  },
];

export interface HeritageEntry {
  place: string;
  era: string;
  body: string;
}

/** Communal bathing traditions we borrow from — credited, not costumed. */
export const HERITAGE: HeritageEntry[] = [
  {
    place: "Finland",
    era: "from roughly 2000 BCE",
    body: "The savusauna — a smoke sauna with no chimney — began as a dug pit warmed by fire-heated stones. It was where families washed, gave birth and prepared their dead. The word sauna, and the löyly we pour on the rocks, are both Finnish.",
  },
  {
    place: "Rome",
    era: "2nd century BCE onward",
    body: "The thermae turned bathing into public infrastructure: hot caldarium, warm tepidarium, cold frigidarium, then the same cycle of heat and cold we run today. Entry was cheap or free, and the point was as much civic as physical.",
  },
  {
    place: "Aotearoa",
    era: "pre-European",
    body: "Māori used geothermal waiariki — hot pools and steam vents, especially around Rotorua and Taupō — for warmth, washing, cooking and rongoā. Those are living sites with their own tikanga; we are guests on that coastline, not an extension of it.",
  },
  {
    place: "Türkiye and the Levant",
    era: "7th century CE onward",
    body: "The hammam grew out of the Roman bath and became a neighbourhood fixture: steam, scrub, cold rinse, then long conversation in the cooling room. The social half of the ritual was never optional.",
  },
];

export interface EtiquetteRule {
  title: string;
  body: string;
}

/** House rules. Short, so people actually read them before they arrive. */
export const ETIQUETTE: EtiquetteRule[] = [
  {
    title: "Keep the volume low",
    body: "Talk to the person beside you, not across the room. A sauna is small and hard-surfaced, so a normal outdoor voice lands twice as loud in here.",
  },
  {
    title: "Quiet for the löyly",
    body: "When water goes on the rocks, conversation stops. Let the steam roll through and settle — thirty seconds — then pick the thread back up.",
  },
  {
    title: "Ask before you pour",
    body: "The ladle is shared. Check with the bench before adding heat, and go easy: someone on the top tier is already ten degrees hotter than you.",
  },
  {
    title: "A towel between you and the wood",
    body: "Sit on a towel every round, and rinse off before your first one. It keeps the benches clean for the next eight people.",
  },
  {
    title: "Mind the door",
    body: "In and out in one movement. A door held open drops the room several degrees and costs the fire ten minutes of work.",
  },
  {
    title: "Phones in the basket",
    body: "No screens, no photos of other guests. The basket by the door is the whole policy, and it is the reason the hour feels different.",
  },
  {
    title: "Shuffle up",
    body: "Eight seats means eight. Slide along when someone comes back from the water rather than making them climb over you.",
  },
  {
    title: "Leave when you need to",
    body: "Stepping out early is normal and nobody is counting. Tell the crew if you feel light-headed — there is no prize for staying in.",
  },
];

export interface SessionTheme {
  name: string;
  audience: string;
  body: string;
}

/** Themed hours. Same trailer, different room. */
export const SESSION_THEMES: SessionTheme[] = [
  {
    name: "Social sauna",
    audience: "Everyone, mixed",
    body: "The default hour. Conversation is welcome, strangers introduce themselves, and most weeks somebody is on their first round.",
  },
  {
    name: "Silent sauna",
    audience: "Everyone, mixed",
    body: "No conversation at all, start to finish. Just the fire, the löyly and the water. The most popular slot with shift workers and anyone coming off a hard week.",
  },
  {
    name: "Women's only",
    audience: "Women and non-binary guests",
    body: "A women's bench with a woman on crew, run to the same heat and the same rhythm as any other session.",
  },
  {
    name: "Men's only",
    audience: "Men and non-binary guests",
    body: "A men's bench, often booked out by clubs and teams after training. Same rules, same volume, same quiet for the löyly.",
  },
  {
    name: "Family sauna",
    audience: "Tamariki with a caregiver",
    body: "Cooler room, shorter rounds and the lower bench only. Every child under 16 sits with their caregiver, and the plunge is optional.",
  },
];
