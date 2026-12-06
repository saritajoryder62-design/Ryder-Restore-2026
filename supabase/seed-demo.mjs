/**
 * Demo data for the recruiter demo deployment. NEVER for the live project.
 *
 *   node supabase/seed-demo.mjs --dry-run   print what it would write, no network
 *   node supabase/seed-demo.mjs             write it to the demo project
 *
 * --dry-run needs no .env file at all. A real run reads .env.demo only (never .env or .env.local), and refuses to run unless:
 *   - .env.demo sets DEMO_MODE=1, and
 *   - its NEXT_PUBLIC_SUPABASE_URL is not the URL in .env or .env.local.
 * So a mistake in .env.demo cannot point it at the live database.
 *
 * Creates sessions for today and the next 6 days (New Zealand time), fake
 * bookings on them, and new enquiries for triage to answer. Every guest email
 * ends in @example.com, a domain reserved so it can never reach a real inbox.
 * Safe to re-run: it first deletes what an earlier run seeded (rows with an
 * @example.com email, and prep tasks on the seeded sessions), then writes again.
 * Key values are never printed.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DRY_RUN = process.argv.includes("--dry-run");
const DEMO_DOMAIN = "@example.com";
const DAYS = 7;
const PRICE_CENTS = 3500; // PRICE_PER_SEAT in lib/data.ts, in cents

function readEnvFile(file) {
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) return null;
  const values = {};
  for (const line of fs.readFileSync(full, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    values[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
  }
  return values;
}

function stop(message) {
  console.error(`\nseed-demo: ${message}\nNothing was written.\n`);
  process.exit(1);
}

// ------------------------------------------------------------------ the data
function nzToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Pacific/Auckland",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDays(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// Same three locations as supabase/seed.sql.
const LOCATIONS = [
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

const GUESTS = [
  "Aroha Ngata", "Tama Walker", "Mere Tūhoe", "Liam O'Connor", "Priya Sharma", "Hemi Parata",
  "Sophie Chen", "Ana Fifita", "Jack Thompson", "Wiremu Rāwiri", "Isla Murray", "Kenji Sato",
  "Moana Te Kani", "Noah Williams", "Ruby Patel", "Nikau Hēnare", "Olivia Brown", "Ngaio Tipene",
];

const ENQUIRIES = [
  ["Kiri Matiu", "Kia ora! What should I bring to my first session, and is there somewhere to get changed?"],
  ["Daniel Brooks", "Hi, how much would it cost to book the whole sauna privately for a work team of 8 on a Friday evening?"],
  ["Lena Fischer", "Hello, do you have any space at Pukehina next Saturday morning? Two of us."],
  ["Tui Herewini", "Is the cold plunge okay if I have high blood pressure? Thinking of booking for my birthday."],
  ["Sam Okafor", "Can I move my booking to a different day? I booked Hamurana but can no longer make it."],
];

function slug(name) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, ".")
    .replace(/^\.|\.$/g, "");
}

function buildSeed(today) {
  const sessions = [];
  for (let day = 0; day < DAYS; day += 1) {
    const date = addDays(today, day);
    const location = LOCATIONS[day % LOCATIONS.length];
    for (const time of ["06:30", "17:30"]) {
      sessions.push({
        id: `${location.id}-${date}-${time.replace(":", "")}`,
        location_id: location.id,
        date,
        start_time: time,
        capacity: 8,
        status: "open",
      });
    }
  }

  // 1 to 3 bookings per session, so every day has something for triage to do.
  const bookings = [];
  let guest = 0;
  sessions.forEach((session, index) => {
    const count = (index % 3) + 1;
    for (let n = 0; n < count; n += 1) {
      const name = GUESTS[guest % GUESTS.length];
      const seats = ((index + n) % 3) + 1;
      bookings.push({
        session_id: session.id,
        name,
        email: `${slug(name)}${DEMO_DOMAIN}`,
        phone: `021 555 0${String(100 + guest).padStart(3, "0")}`,
        seats,
        status: "confirmed",
        reference: `RR-9${String(guest).padStart(4, "0")}`,
        amount_cents: seats * PRICE_CENTS,
        paid_at: new Date().toISOString(),
      });
      guest += 1;
    }
  });

  const enquiries = ENQUIRIES.map(([name, message]) => ({
    customer_name: name,
    customer_email: `${slug(name)}${DEMO_DOMAIN}`,
    message,
    status: "unprocessed",
  }));

  return { sessions, bookings, enquiries };
}

// ------------------------------------------------------------------ run
const today = nzToday();
const seed = buildSeed(today);
const sessionIds = seed.sessions.map((session) => session.id);

console.log(`\nDemo seed for ${today} + ${DAYS - 1} days`);
console.log(`  ${seed.sessions.length} sessions, ${seed.bookings.length} bookings, ${seed.enquiries.length} enquiries`);

if (DRY_RUN) {
  for (const session of seed.sessions) {
    const guests = seed.bookings.filter((booking) => booking.session_id === session.id);
    console.log(`  ${session.id}: ${guests.map((g) => `${g.name} x${g.seats}`).join(", ")}`);
  }
  for (const enquiry of seed.enquiries) console.log(`  enquiry from ${enquiry.customer_name}`);
  console.log("\n--dry-run: nothing was written.\n");
  process.exit(0);
}

// ------------------------------------------------------------------ safety
const demoEnv = readEnvFile(".env.demo");
if (!demoEnv) stop("no .env.demo file. Copy .env.example to .env.demo and fill in the DEMO project's values.");
if (!["1", "true"].includes((demoEnv.DEMO_MODE ?? "").toLowerCase())) {
  stop(".env.demo must set DEMO_MODE=1.");
}

const url = demoEnv.NEXT_PUBLIC_SUPABASE_URL;
const key = demoEnv.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) stop(".env.demo needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the demo project.");

const normalise = (value) => (value ?? "").trim().replace(/\/+$/, "").toLowerCase();
for (const file of [".env", ".env.local"]) {
  const other = readEnvFile(file);
  if (other?.NEXT_PUBLIC_SUPABASE_URL && normalise(other.NEXT_PUBLIC_SUPABASE_URL) === normalise(url)) {
    stop(`.env.demo points at the same Supabase project as ${file}. The demo needs its own project.`);
  }
}


const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function step(label, query) {
  const { error } = await query;
  if (error) stop(`${label} failed: ${error.message}`);
  console.log(`  [x] ${label}`);
}

await step("locations", db.from("locations").upsert(LOCATIONS, { onConflict: "id" }));
await step("sessions", db.from("sessions").upsert(seed.sessions, { onConflict: "id" }));

// Clear an earlier run's rows. Only seeded rows: emails on the reserved domain.
await step("clear old drafts", db.from("email_drafts").delete().like("customer_email", `%${DEMO_DOMAIN}`));
await step("clear old prep tasks", db.from("prep_tasks").delete().in("session_id", sessionIds));
await step("clear old enquiries", db.from("enquiries").delete().like("customer_email", `%${DEMO_DOMAIN}`));
await step("clear old bookings", db.from("bookings").delete().like("email", `%${DEMO_DOMAIN}`));

await step("bookings", db.from("bookings").insert(seed.bookings));
await step("enquiries", db.from("enquiries").insert(seed.enquiries));

console.log("\nDone. Run triage from /admin on the demo site to draft the emails.\n");
