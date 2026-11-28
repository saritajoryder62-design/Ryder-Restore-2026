import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseEnv } from "@/lib/supabase/env";
import { mailerConfigured } from "@/lib/email/mailer";
import { siteUrl, stripeConfigured } from "@/lib/stripe/client";
import type { AvailabilityRow, BookingRow } from "@/lib/supabase/types";
import { addDays, nzToday } from "@/lib/utils";
import {
  BookingInputSchema,
  EnquiryInputSchema,
  type EnquiryInput,
  type HealthCheck,
  type HealthCheckItem,
} from "@/lib/agent/schemas";
import { HOUR_MS, nzStartsAt } from "@/lib/agent/time";

// Daily synthetic health check ("canary") //
// Proves the booking and enquiry pipelines still accept a customer, without
// leaving anything a real customer or the revenue totals could trip over.

type Admin = ReturnType<typeof createAdminClient>;

const SYNTHETIC_GUEST = {
  name: "Synthetic Monitor",
  email: "synthetic-monitor@example.com",
  phone: "021 000 0000",
  seats: 1,
};

const SYNTHETIC_ENQUIRY: EnquiryInput = {
  customerName: "Mere Tapsell (synthetic)",
  customerEmail: "synthetic-enquiry@example.com",
  message:
    "Kia ora, I am organising a private group hire for 8 of us for a 40th birthday near " +
    "Rotorua in a few weeks. Could we have the whole trailer to ourselves at Hamurana, and " +
    "is there a cold plunge on site or do we use the springs? Also keen to know what we " +
    "should bring. Thanks!",
  isSynthetic: true,
};

/** Prefer the session nearest to this far ahead. */
const TARGET_HOURS_AHEAD = 48;
const PREFERRED_LOCATION = "hamurana";
/** How long the hold would last if the release step never ran. */
const HOLD_MINUTES = 1;
/** Old synthetic rows are deleted so they never pile up or use up references. */
const KEEP_SYNTHETIC_DAYS = 7;
const KEEP_HEALTH_CHECK_DAYS = 60;

function message(cause: unknown) {
  if (cause instanceof Error) return cause.message;
  if (cause && typeof cause === "object" && "message" in cause) return String(cause.message);
  return String(cause);
}

// Enquiries: the one way a row gets into the enquiries table //
export async function createEnquiry(admin: Admin, input: EnquiryInput) {
  const parsed = EnquiryInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid enquiry." };
  }

  const { data, error } = await admin
    .from("enquiries")
    .insert({
      customer_name: parsed.data.customerName,
      customer_email: parsed.data.customerEmail,
      message: parsed.data.message,
      is_synthetic: parsed.data.isSynthetic,
    })
    .select("id")
    .single();

  if (error || !data) return { ok: false as const, error: error?.message ?? "No row returned." };
  return { ok: true as const, id: data.id as string };
}

// Check 1: the public booking page answers //
async function checkSite(): Promise<HealthCheckItem> {
  const url = `${siteUrl()}/book`;
  try {
    const response = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: { "user-agent": "ryder-restore-synthetic-monitor" },
    });
    return {
      name: "Booking page",
      result: response.ok ? "pass" : "fail",
      detail: `${url} answered ${response.status}.`,
    };
  } catch (cause) {
    return { name: "Booking page", result: "fail", detail: `${url} did not answer: ${message(cause)}` };
  }
}

// Check 2: a guest can hold a seat //
// Uses hold_seats() with the public key, exactly as the booking form does. The
// hold is 'pending', so no confirmation email goes out and nothing is charged.
// It is then flagged is_synthetic and cancelled straight away, which gives the
// seat back. If that release failed, the hold would lapse by itself in a minute.
async function checkBooking(admin: Admin): Promise<HealthCheckItem> {
  const name = "Booking pipeline";
  const { url, key } = supabaseEnv();
  const guest = createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const today = nzToday();
  const { data: rows, error: rosterError } = await guest
    .from("session_availability")
    .select("*")
    .eq("status", "open")
    .gte("date", today)
    .lte("date", addDays(today, 14));

  if (rosterError) {
    return { name, result: "fail", detail: `Could not read the roster: ${rosterError.message}` };
  }

  const now = Date.now();
  const target = now + TARGET_HOURS_AHEAD * HOUR_MS;
  const candidates = ((rows ?? []) as AvailabilityRow[])
    .map((row) => ({ row, startsAt: nzStartsAt(row.date, String(row.start_time)) }))
    // Two seats free, so the test never takes the last one from a real guest.
    .filter(({ row, startsAt }) => startsAt > now && row.seats_left >= 2)
    .sort((a, b) => {
      const preferred =
        Number(b.row.location_id === PREFERRED_LOCATION) -
        Number(a.row.location_id === PREFERRED_LOCATION);
      return preferred || Math.abs(a.startsAt - target) - Math.abs(b.startsAt - target);
    });

  const chosen = candidates[0]?.row;
  if (!chosen) {
    return {
      name,
      result: "skip",
      detail: "No open session with 2 free seats in the next 14 days, so there was nothing to test against.",
    };
  }

  const input = BookingInputSchema.safeParse({ sessionId: chosen.session_id, ...SYNTHETIC_GUEST });
  if (!input.success) {
    return { name, result: "fail", detail: `Test booking failed validation: ${input.error.issues[0]?.message}` };
  }

  const { data: held, error: holdError } = await guest.rpc("hold_seats", {
    p_session_id: input.data.sessionId,
    p_name: input.data.name,
    p_email: input.data.email,
    p_phone: input.data.phone,
    p_seats: input.data.seats,
    p_hold_minutes: HOLD_MINUTES,
  });

  const booking = (Array.isArray(held) ? held[0] : held) as BookingRow | null;
  if (holdError || !booking) {
    return {
      name,
      result: "fail",
      detail: `hold_seats() refused the test booking on ${chosen.session_id}: ${holdError?.message ?? "no row returned"}`,
    };
  }

  // Release the seat. Always attempted, flagged or not.
  const released = { status: "cancelled", expires_at: new Date().toISOString() };
  const { error: flagError } = await admin
    .from("bookings")
    .update({ ...released, is_synthetic: true })
    .eq("id", booking.id);

  if (flagError) {
    // Most likely the is_synthetic column is missing. Still give the seat back.
    const { error: releaseError } = await admin.from("bookings").delete().eq("id", booking.id);
    return {
      name,
      result: "fail",
      detail:
        `Held ${booking.reference} but could not flag it as synthetic (${flagError.message}). ` +
        (releaseError
          ? `Removing it also failed (${releaseError.message}); the hold lapses in ${HOLD_MINUTES} minute.`
          : "The test booking was removed."),
    };
  }

  return {
    name,
    result: "pass",
    detail: `Held 1 seat on ${chosen.session_id} as ${booking.reference}, flagged it synthetic and released it.`,
  };
}

// Check 3: an enquiry can be saved //
async function checkEnquiry(admin: Admin): Promise<HealthCheckItem> {
  const saved = await createEnquiry(admin, SYNTHETIC_ENQUIRY);
  return saved.ok
    ? { name: "Enquiry pipeline", result: "pass", detail: "Saved a synthetic enquiry for triage." }
    : { name: "Enquiry pipeline", result: "fail", detail: `Could not save an enquiry: ${saved.error}` };
}

// Check 4: the services a real booking depends on are switched on //
function checkConfig(): HealthCheckItem {
  const missing = [
    !stripeConfigured() && "Stripe (STRIPE_SECRET_KEY)",
    !mailerConfigured() && "email (RESEND_API_KEY)",
  ].filter(Boolean);

  return missing.length === 0
    ? { name: "Payments and email", result: "pass", detail: "Stripe and the mailer are configured." }
    : { name: "Payments and email", result: "fail", detail: `Not configured: ${missing.join(", ")}.` };
}

// Housekeeping: synthetic rows only ever live for a week //
async function prune(admin: Admin) {
  const syntheticCutoff = new Date(Date.now() - KEEP_SYNTHETIC_DAYS * 24 * HOUR_MS).toISOString();
  const healthCutoff = new Date(Date.now() - KEEP_HEALTH_CHECK_DAYS * 24 * HOUR_MS).toISOString();

  const results = await Promise.all([
    admin.from("bookings").delete().eq("is_synthetic", true).lt("created_at", syntheticCutoff),
    // Drafts written for a synthetic enquiry go with it (on delete cascade).
    admin.from("enquiries").delete().eq("is_synthetic", true).lt("created_at", syntheticCutoff),
    admin.from("agent_health_checks").delete().lt("created_at", healthCutoff),
  ]);

  for (const { error } of results) {
    if (error) console.warn("[agent] prune failed:", error.message);
  }
}

export async function runSyntheticCheck(source: "manual" | "cron"): Promise<HealthCheck> {
  const admin = createAdminClient();

  const checks = await Promise.all([
    checkSite(),
    checkBooking(admin).catch(
      (cause): HealthCheckItem => ({ name: "Booking pipeline", result: "fail", detail: message(cause) }),
    ),
    checkEnquiry(admin).catch(
      (cause): HealthCheckItem => ({ name: "Enquiry pipeline", result: "fail", detail: message(cause) }),
    ),
    checkConfig(),
  ]);

  const status: HealthCheck["status"] = checks.some((check) => check.result === "fail")
    ? "failed"
    : checks.some((check) => check.result === "skip")
      ? "degraded"
      : "ok";

  const createdAt = new Date().toISOString();
  const { error } = await admin
    .from("agent_health_checks")
    .insert({ status, checks, source, created_at: createdAt });
  if (error) console.error("[agent] could not log the health check:", error.message);

  const summary = checks.map((check) => `${check.name}: ${check.result}`).join(", ");
  if (status === "failed") console.error(`[agent] synthetic check FAILED — ${summary}`);
  else console.log(`[agent] synthetic check ${status} — ${summary}`);

  await prune(admin);

  return { status, checks, createdAt };
}
