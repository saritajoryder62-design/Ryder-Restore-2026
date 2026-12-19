/**
 * Supabase connection checklist.
 *
 *   node supabase/check.mjs           read-only checks
 *   node supabase/check.mjs --book    also holds a dummy seat end to end
 *
 * Uses the same publishable credentials the browser uses, so it exercises the
 * anonymous path exactly as a real visitor does: RLS included. Key values are
 * never printed, only a prefix.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WANT_BOOKING = process.argv.includes("--book");

const PASS = "PASS";
const FAIL = "FAIL";
const SKIP = "SKIP";
const results = [];

function record(status, label, detail) {
  results.push({ status, label, detail });
  const mark = status === PASS ? "[x]" : status === SKIP ? "[-]" : "[ ]";
  console.log(`${mark} ${status}  ${label}${detail ? `\n         ${detail}` : ""}`);
}

/** Minimal .env reader — .env.local wins over .env, same as Next. */
function loadEnv() {
  const merged = {};
  for (const file of [".env", ".env.local"]) {
    const full = path.join(ROOT, file);
    if (!fs.existsSync(full)) continue;
    for (const line of fs.readFileSync(full, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 1) continue;
      const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      merged[trimmed.slice(0, eq).trim()] = value;
    }
  }
  return merged;
}

const env = loadEnv();
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key =
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

console.log("\nSupabase connection checklist\n" + "-".repeat(60));

// 1 -------------------------------------------------------------- variables
if (!url || !key) {
  record(
    FAIL,
    "Environment variables set",
    "Need NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY " +
      "in .env.local. See .env.example.",
  );
  process.exit(1);
}
record(
  PASS,
  "Environment variables set",
  `${new URL(url).host} · key ${key.slice(0, 12)}… (${key.length} chars)`,
);

const headers = { apikey: key, Authorization: `Bearer ${key}` };

async function rest(pathname, init = {}) {
  const response = await fetch(`${url}/rest/v1/${pathname}`, {
    ...init,
    headers: { ...headers, ...(init.headers ?? {}) },
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, ok: response.ok, body };
}

function message(body) {
  if (!body) return "";
  if (typeof body === "string") return body.slice(0, 200);
  return body.message ?? JSON.stringify(body).slice(0, 200);
}

// 2 ------------------------------------------------------------ reachability
const health = await fetch(`${url}/auth/v1/health`, { headers }).catch((e) => e);
if (health instanceof Error) {
  record(FAIL, "Project reachable", health.message);
  process.exit(1);
}
record(
  health.ok ? PASS : FAIL,
  "Project reachable (auth service responds)",
  health.ok ? `HTTP ${health.status}` : `HTTP ${health.status} — check the URL and key`,
);

// 3 ---------------------------------------------------------------- schema
const locations = await rest("locations?select=id,name&order=sort_order");
const schemaReady = locations.ok;
record(
  schemaReady ? PASS : FAIL,
  "Table public.locations exists and is readable by anon",
  schemaReady
    ? `${locations.body.length} location(s)`
    : `${message(locations.body)} — run supabase/schema.sql, then supabase/seed.sql`,
);

const sessions = await rest("sessions?select=id&limit=1");
record(
  sessions.ok ? PASS : FAIL,
  "Table public.sessions exists and is readable by anon",
  sessions.ok ? "" : message(sessions.body),
);

// 4 ---------------------------------------------------------------- the view
const availability = await rest(
  "session_availability?select=session_id,date,start_time,capacity,status,seats_taken,seats_left&order=date&order=start_time",
);
record(
  availability.ok ? PASS : FAIL,
  "View public.session_availability readable by anon",
  availability.ok ? `${availability.body.length} session row(s)` : message(availability.body),
);

// 5 ------------------------------------------------------------- RLS on rows
// Anonymous visitors must not see customer names, emails or phone numbers.
const bookings = await rest("bookings?select=id,email&limit=1");
// A missing table would pass this check for the wrong reason, so call it out.
const bookingsMissing = bookings.status === 404;
const rlsHolds = !bookings.ok || (Array.isArray(bookings.body) && bookings.body.length === 0);
record(
  bookingsMissing ? SKIP : rlsHolds ? PASS : FAIL,
  "RLS hides customer bookings from anon",
  bookingsMissing
    ? "table public.bookings does not exist yet"
    : rlsHolds
      ? "no rows returned without a signed-in admin"
      : "customer rows are readable anonymously — re-run the RLS section of schema.sql",
);

// 6 ------------------------------------------------------------------- RPC
// book_seats() confirms seats without taking payment, so the public key must
// be refused. Guests book through hold_seats(), checked in section 9.
const probe = await fetch(`${url}/rest/v1/rpc/book_seats`, {
  method: "POST",
  headers: { ...headers, "Content-Type": "application/json" },
  body: JSON.stringify({
    p_session_id: "__connection_check__",
    p_name: "Check Script",
    p_email: "check@example.com",
    p_phone: "0211234567",
    p_seats: 1,
  }),
});
const probeBody = await probe.text();
const bookSeatsMissing = probeBody.includes("Could not find the function");
const bookSeatsLocked =
  probe.status === 401 || probe.status === 403 || probeBody.includes("permission denied");
record(
  bookSeatsMissing ? FAIL : bookSeatsLocked ? PASS : FAIL,
  "book_seats() is NOT callable by anon",
  bookSeatsMissing
    ? "function missing — run supabase/schema.sql"
    : bookSeatsLocked
      ? "anon is refused, as it must be"
      : `anon reached it (HTTP ${probe.status}) — run supabase/admin-panel.sql`,
);

// 7 ------------------------------------------------- guest self-service RPCs
// Server only since security_4_limit_booking_lookups.sql: with the public key
// anyone could guess references. Probed with a reference that cannot exist.
for (const [fn, args] of [
  ["find_booking", { p_reference: "RR-00000", p_email: "nobody@example.test" }],
  ["cancel_booking", { p_reference: "RR-00000", p_email: "nobody@example.test" }],
  [
    "reschedule_booking",
    {
      p_reference: "RR-00000",
      p_email: "nobody@example.test",
      p_new_session_id: "__connection_check__",
    },
  ],
]) {
  const response = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const text = await response.text();
  const missing = text.includes("Could not find the function");
  const locked = text.includes("permission denied");
  record(
    locked ? PASS : FAIL,
    `${fn}() is NOT callable by anon`,
    locked
      ? "anon is refused, as it must be"
      : missing
        ? "function missing — run supabase/manage.sql"
        : `anon reached it (HTTP ${response.status}) — run supabase/migrations/security_4_limit_booking_lookups.sql`,
  );
}

// 8 ------------------------------------------------------------------ mailer
// SMTP is the active transport; Resend is only a fallback.
if (env.SMTP_USER && env.SMTP_PASS) {
  const placeholder = /PASTE|your16char|APP_PASSWORD/i.test(env.SMTP_PASS);
  if (placeholder) {
    record(FAIL, "SMTP password set", "SMTP_PASS is still the placeholder — paste a real Gmail app password");
  } else {
    // Log in for real: a bad app password fails here, not at the first booking.
    const nodemailer = (await import("nodemailer")).default;
    const port = Number(env.SMTP_PORT ?? 465);
    try {
      await nodemailer
        .createTransport({
          host: env.SMTP_HOST ?? "smtp.gmail.com",
          port,
          secure: port === 465,
          auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
        })
        .verify();
      record(PASS, "SMTP login accepted", `${env.SMTP_USER} on ${env.SMTP_HOST ?? "smtp.gmail.com"}:${port}`);
    } catch (cause) {
      record(FAIL, "SMTP login accepted", String(cause?.message ?? cause).slice(0, 200));
    }
  }
} else if (env.RESEND_API_KEY) {
  const response = await fetch("https://api.resend.com/domains", {
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}` },
  });
  const body = await response.text();
  const valid = response.ok || body.includes("restricted_api_key");
  record(
    valid ? PASS : FAIL,
    "Resend API key accepted (fallback transport)",
    valid
      ? "key works, but only delivers to the Resend account holder until a domain is verified"
      : `HTTP ${response.status} ${body.slice(0, 140)}`,
  );
} else {
  record(FAIL, "Mail transport configured", "set SMTP_USER and SMTP_PASS — see .env.example");
}

record(
  env.MAIL_FROM ? PASS : FAIL,
  "MAIL_FROM set",
  env.MAIL_FROM ?? "add MAIL_FROM — see .env.example",
);
record(
  env.OWNER_EMAIL ? PASS : FAIL,
  "OWNER_EMAIL set (owner notifications)",
  env.OWNER_EMAIL ?? "add OWNER_EMAIL — no owner copies will be sent without it",
);
record(
  env.NEXT_PUBLIC_SITE_URL ? PASS : FAIL,
  "NEXT_PUBLIC_SITE_URL set (links in emails)",
  env.NEXT_PUBLIC_SITE_URL ?? "add NEXT_PUBLIC_SITE_URL — manage links will point at localhost",
);

// 9 ------------------------------------------------------------------ stripe
let holdReady = false;
for (const [fn, args] of [
  ["hold_seats", { p_session_id: "__connection_check__", p_name: "Check Script", p_email: "check@example.com", p_phone: "0211234567", p_seats: 1 }],
]) {
  const response = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const text = await response.text();
  const wired = text.includes("SESSION_NOT_FOUND");
  if (fn === "hold_seats") holdReady = wired;
  record(
    wired ? PASS : FAIL,
    `Function public.${fn}() callable by anon`,
    wired ? "rejected an unknown session, as expected" : `HTTP ${response.status} ${text.slice(0, 140)} — run supabase/payments.sql`,
  );
}

// confirm_payment must NOT be reachable with the public key, or anyone could
// mark their own booking paid without paying.
{
  const response = await fetch(`${url}/rest/v1/rpc/confirm_payment`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ p_stripe_session_id: "cs_probe", p_payment_intent: "pi_probe", p_amount_cents: 1 }),
  });
  const text = await response.text();
  const locked = response.status === 401 || response.status === 403 || text.includes("permission denied");
  const missing = text.includes("Could not find the function");
  record(
    missing ? FAIL : locked ? PASS : FAIL,
    "confirm_payment() is NOT callable by anon",
    missing
      ? "function missing — run supabase/payments.sql"
      : locked
        ? "anon is refused, as it must be"
        : `anon reached it (HTTP ${response.status}) — re-run the privileges block of payments.sql`,
  );
}

const stripeKey = env.STRIPE_SECRET_KEY;
if (!stripeKey || stripeKey.includes("PASTE")) {
  record(FAIL, "Stripe secret key set", "STRIPE_SECRET_KEY missing or still a placeholder");
} else {
  const response = await fetch("https://api.stripe.com/v1/balance", {
    headers: { Authorization: `Bearer ${stripeKey}` },
  });
  const body = await response.json().catch(() => null);
  record(
    response.ok ? PASS : FAIL,
    "Stripe secret key accepted",
    response.ok
      ? `${stripeKey.startsWith("sk_test") ? "TEST mode" : "LIVE mode"} · key works`
      : body?.error?.message ?? `HTTP ${response.status}`,
  );
}

record(
  env.STRIPE_WEBHOOK_SECRET && !env.STRIPE_WEBHOOK_SECRET.includes("PASTE") ? PASS : FAIL,
  "Stripe webhook secret set",
  env.STRIPE_WEBHOOK_SECRET && !env.STRIPE_WEBHOOK_SECRET.includes("PASTE")
    ? "set"
    : "STRIPE_WEBHOOK_SECRET missing — run `stripe listen --forward-to localhost:3001/api/stripe/webhook`",
);

record(
  env.SUPABASE_SERVICE_ROLE_KEY && !env.SUPABASE_SERVICE_ROLE_KEY.includes("PASTE") ? PASS : FAIL,
  "Supabase service role key set (webhook writes)",
  env.SUPABASE_SERVICE_ROLE_KEY && !env.SUPABASE_SERVICE_ROLE_KEY.includes("PASTE")
    ? "set"
    : "SUPABASE_SERVICE_ROLE_KEY missing — the webhook cannot confirm payments without it",
);

// 9 --------------------------------------------------------------- seed data
const seeded = schemaReady && locations.body.length >= 3 && availability.ok && availability.body.length > 0;
record(
  seeded ? PASS : FAIL,
  "Seed roster loaded",
  seeded
    ? `${locations.body.length} locations, ${availability.body.length} sessions`
    : "run supabase/seed.sql in the SQL editor",
);

// 8 ------------------------------------------------------- dummy round trip
let booking = null;

if (!WANT_BOOKING) {
  record(SKIP, "Dummy hold round trip", "pass --book to run it");
} else if (!holdReady || !availability.ok) {
  record(SKIP, "Dummy hold round trip", "earlier checks failed");
} else {
  const today = new Date().toISOString().slice(0, 10);
  const target = availability.body.find(
    (row) => row.status === "open" && row.seats_left > 0 && row.session_id && row.date >= today,
  );

  if (!target) {
    record(SKIP, "Dummy hold round trip", "no open future session with a free seat");
  } else {
    const before = target.seats_taken;
    // The same unpaid hold a guest gets on the way to Stripe. Postgres sets the
    // time, so the seat comes back on its own after 30 minutes.
    const response = await fetch(`${url}/rest/v1/rpc/hold_seats`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        p_session_id: target.session_id,
        p_name: "Connection Check",
        p_email: "connection-check@example.test",
        p_phone: "0270000000",
        p_seats: 1,
      }),
    });
    const text = await response.text();

    if (!response.ok) {
      record(FAIL, "Dummy hold round trip", `HTTP ${response.status} ${text.slice(0, 180)}`);
    } else {
      const row = JSON.parse(text);
      booking = Array.isArray(row) ? row[0] : row;
      record(
        PASS,
        "Dummy hold round trip",
        `reference ${booking.reference} on ${target.session_id}`,
      );

      // The seat count must move for anonymous readers too. It will not if the
      // availability view is left on security_invoker = true, because RLS then
      // hides every booking row from the aggregate.
      const after = await rest(
        `session_availability?select=seats_taken,seats_left&session_id=eq.${encodeURIComponent(target.session_id)}`,
      );
      const taken = after.ok && after.body[0] ? after.body[0].seats_taken : null;
      const moved = taken === before + 1;
      record(
        moved ? PASS : FAIL,
        "Seat count visible to anon after hold",
        moved
          ? `seats_taken ${before} -> ${taken}`
          : `seats_taken stayed at ${taken} (expected ${before + 1}) — re-run the ` +
            "session_availability section of schema.sql so the view is not blinded by RLS",
      );
    }
  }
}

// ------------------------------------------------------------------- summary
const failed = results.filter((r) => r.status === FAIL);
console.log("-".repeat(60));
console.log(
  `${results.filter((r) => r.status === PASS).length} passed, ${failed.length} failed, ` +
    `${results.filter((r) => r.status === SKIP).length} skipped`,
);

if (booking) {
  console.log(
    "\nDummy hold left in public.bookings. It stops holding the seat after 30 minutes;\n" +
      "remove the row from the SQL editor with:\n" +
      `  delete from public.bookings where reference = '${booking.reference}';`,
  );
}

process.exit(failed.length > 0 ? 1 : 0);
