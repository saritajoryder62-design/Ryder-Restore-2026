import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import type { BookingRow, SessionRow, LocationRow } from "@/lib/supabase/types";
import { addDays, nzToday } from "@/lib/utils";
import {
  type RunOutcome,
  type RunSource,
  type TriageOutput,
  type TriageSummary,
} from "@/lib/agent/schemas";
import { recordRun } from "@/lib/agent/runs";
import { guardDraft, guardedSummary } from "@/lib/agent/draft-guard";
import { HOUR_MS, nzStartsAt } from "@/lib/agent/time";
import {
  callModel,
  triageModel,
  type EnquiryRow,
  newUsage,
  modelsUsed,
  type Usage,
  type Workload,
} from "@/lib/agent/triage-model";

// Daily AI triage: upcoming bookings + new enquiries -> prep tasks + email drafts //
// Nothing here sends an email. Drafts wait in email_drafts as 'pending' until
// the admin approves them on the dashboard. The prompt and the model call live
// in lib/agent/triage-model.ts.

export type Admin = ReturnType<typeof createAdminClient>;

const WINDOW_HOURS = 72;
/** Per run, so the model's reply stays a sensible size. The rest wait a day. */
const MAX_BOOKINGS = 25;
const MAX_ENQUIRIES = 15;

export function aiConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

function emptySummary(message: string | null): TriageSummary {
  return {
    ran: false,
    message,
    sessionsConsidered: 0,
    bookingsConsidered: 0,
    enquiriesConsidered: 0,
    tasksCreated: 0,
    draftsCreated: 0,
  };
}

// Step 1: read what needs doing, minus anything a previous run already covered //
async function loadWorkload(admin: Admin): Promise<Workload> {
  const today = nzToday();
  const now = Date.now();

  const [sessionsResult, locationsResult, enquiriesResult] = await Promise.all([
    admin
      .from("sessions")
      .select("*")
      .gte("date", today)
      .lte("date", addDays(today, 4))
      .order("date")
      .order("start_time"),
    admin.from("locations").select("*"),
    admin
      .from("enquiries")
      .select("id, customer_name, customer_email, message, is_synthetic")
      .eq("status", "unprocessed")
      .order("created_at")
      .limit(MAX_ENQUIRIES),
  ]);

  const failed = sessionsResult.error ?? locationsResult.error ?? enquiriesResult.error;
  if (failed) throw new Error(failed.message);

  const upcoming = ((sessionsResult.data ?? []) as SessionRow[]).filter((session) => {
    const startsAt = nzStartsAt(session.date, String(session.start_time));
    return startsAt > now && startsAt <= now + WINDOW_HOURS * HOUR_MS;
  });
  const sessionIds = upcoming.map((session) => session.id);
  const locations = (locationsResult.data ?? []) as LocationRow[];

  let bookings: BookingRow[] = [];
  const prepped = new Set<string>();
  const drafted = new Set<string>();

  if (sessionIds.length > 0) {
    const [bookingsResult, tasksResult] = await Promise.all([
      admin
        .from("bookings")
        .select("*")
        .in("session_id", sessionIds)
        .eq("status", "confirmed")
        .eq("is_synthetic", false)
        .order("created_at"),
      admin.from("prep_tasks").select("session_id").in("session_id", sessionIds),
    ]);
    if (bookingsResult.error ?? tasksResult.error) {
      throw new Error((bookingsResult.error ?? tasksResult.error)?.message);
    }

    bookings = (bookingsResult.data ?? []) as BookingRow[];
    for (const task of tasksResult.data ?? []) prepped.add(task.session_id as string);

    if (bookings.length > 0) {
      const draftsResult = await admin
        .from("email_drafts")
        .select("booking_id")
        .in(
          "booking_id",
          bookings.map((booking) => booking.id),
        );
      if (draftsResult.error) throw new Error(draftsResult.error.message);
      for (const draft of draftsResult.data ?? []) drafted.add(draft.booking_id as string);
    }
  }

  // Only sessions with someone booked are worth lighting the fire for.
  const sessions = upcoming
    .map((row) => ({
      row,
      location: locations.find((location) => location.id === row.location_id),
      bookings: bookings.filter((booking) => booking.session_id === row.id),
    }))
    .filter((session) => session.bookings.length > 0);

  return {
    sessions,
    sessionsToPrep: new Set(sessions.map((s) => s.row.id).filter((id) => !prepped.has(id))),
    bookingsToDraft: bookings.filter((booking) => !drafted.has(booking.id)).slice(0, MAX_BOOKINGS),
    enquiries: (enquiriesResult.data ?? []) as EnquiryRow[],
  };
}

// Steps 2 and 3, the prompt and the model call, are in lib/agent/triage-model.ts //

// Step 4: save, trusting the database for names and addresses, not the model //
export async function save(admin: Admin, work: Workload, output: TriageOutput) {
  const sessionById = new Map(work.sessions.map((session) => [session.row.id, session]));
  const bookingById = new Map(work.bookingsToDraft.map((booking) => [booking.id, booking]));
  const enquiryById = new Map(work.enquiries.map((enquiry) => [enquiry.id, enquiry]));

  const tasks = output.prepTasks
    .filter((task) => work.sessionsToPrep.has(task.sessionId) && task.title.trim().length > 0)
    .map((task) => {
      const session = sessionById.get(task.sessionId);
      const aboutGuest = session?.bookings.some((booking) => booking.id === task.bookingId);
      return {
        title: task.title.trim().slice(0, 200),
        notes: task.notes.trim().slice(0, 2000),
        session_id: task.sessionId,
        booking_id: aboutGuest ? task.bookingId : null,
        priority: task.priority,
      };
    });

  let tasksCreated = 0;
  if (tasks.length > 0) {
    const { error } = await admin.from("prep_tasks").insert(tasks);
    if (error) throw new Error(`Could not save prep tasks: ${error.message}`);
    tasksCreated = tasks.length;
  }

  let draftsCreated = 0;
  const triagedEnquiries: string[] = [];

  for (const draft of output.emailDrafts) {
    const booking = draft.kind === "booking" ? bookingById.get(draft.sourceId) : undefined;
    const enquiry = draft.kind === "enquiry" ? enquiryById.get(draft.sourceId) : undefined;
    // An id the model made up, or one already handled in this loop.
    if (!booking && !enquiry) continue;
    if (!draft.subject.trim() || !draft.body.trim()) continue;

    const subject = draft.subject.trim().slice(0, 200);
    const body = draft.body.trim().slice(0, 10000);
    // Saved either way, since the owner approves every email; a failed check
    // puts the reasons at the front of the summary and the dashboard marks it.
    const problems = guardDraft(work, draft);
    if (problems.length > 0) {
      console.warn(`[agent] draft for ${draft.kind} ${draft.sourceId} held for a check:`, problems.join("; "));
    }
    const { error } = await admin.from("email_drafts").insert({
      customer_name: booking?.name ?? enquiry?.customer_name,
      customer_email: booking?.email ?? enquiry?.customer_email,
      // draft_* is what the admin edits; ai_* keeps the model's own words.
      draft_subject: subject,
      draft_body: body,
      ai_subject: subject,
      ai_body: body,
      ai_summary: guardedSummary(draft.summary, problems).slice(0, 1000),
      booking_id: booking?.id ?? null,
      enquiry_id: enquiry?.id ?? null,
      is_synthetic: enquiry?.is_synthetic ?? false,
    });

    // 23505: another run got there first. Already drafted, which is the goal.
    if (error && error.code !== "23505") {
      throw new Error(`Could not save an email draft: ${error.message}`);
    }
    if (!error) draftsCreated += 1;
    if (enquiry) triagedEnquiries.push(enquiry.id);

    bookingById.delete(draft.sourceId);
    enquiryById.delete(draft.sourceId);
  }

  if (triagedEnquiries.length > 0) {
    const { error } = await admin
      .from("enquiries")
      .update({ status: "triaged" })
      .in("id", triagedEnquiries);
    if (error) throw new Error(`Could not mark enquiries as triaged: ${error.message}`);
  }

  return { tasksCreated, draftsCreated };
}

// One run, logged to agent_runs whatever happens //
export async function runTriage(source: RunSource): Promise<TriageSummary> {
  const startedAt = new Date().toISOString();
  const usage = newUsage();
  const log = (outcome: RunOutcome, summary: TriageSummary | null, error: string | null) =>
    recordRun({
      source,
      model: modelsUsed(usage, triageModel()),
      startedAt,
      calls: usage.calls,
      tasksCreated: summary?.tasksCreated ?? 0,
      draftsCreated: summary?.draftsCreated ?? 0,
      outcome,
      error,
    });

  let result: { outcome: RunOutcome; summary: TriageSummary };
  try {
    result = await triage(usage);
  } catch (cause) {
    await log("failed", null, cause instanceof Error ? cause.message : String(cause));
    throw cause;
  }

  const failed = result.outcome === "failed" || result.outcome === "not_configured";
  await log(result.outcome, result.summary, failed ? result.summary.message : null);
  return result.summary;
}

async function triage(usage: Usage): Promise<{ outcome: RunOutcome; summary: TriageSummary }> {
  const admin = createAdminClient();
  const work = await loadWorkload(admin);

  const counts = {
    sessionsConsidered: work.sessions.length,
    bookingsConsidered: work.bookingsToDraft.length,
    enquiriesConsidered: work.enquiries.length,
  };

  const nothingToDo =
    work.sessionsToPrep.size === 0 && work.bookingsToDraft.length === 0 && work.enquiries.length === 0;
  if (nothingToDo) {
    return {
      outcome: "nothing_to_do",
      summary: { ...emptySummary("Nothing new to triage."), ...counts, ran: true },
    };
  }

  if (!aiConfigured()) {
    return {
      outcome: "not_configured",
      summary: { ...emptySummary("AI triage is not switched on: set ANTHROPIC_API_KEY."), ...counts },
    };
  }

  let output: TriageOutput;
  try {
    output = await callModel(work, usage);
  } catch (cause) {
    // Most specific first, so the admin is told what to actually do about it.
    let reason = cause instanceof Error ? cause.message : String(cause);
    if (cause instanceof Anthropic.AuthenticationError) reason = "ANTHROPIC_API_KEY was rejected.";
    else if (cause instanceof Anthropic.RateLimitError) reason = "The AI service is rate limited. Try again shortly.";
    else if (cause instanceof Anthropic.APIConnectionError) reason = "Could not reach the AI service.";
    else if (cause instanceof Anthropic.APIError) reason = `The AI service returned ${cause.status}.`;

    console.error("[agent] triage model call failed:", cause);
    return { outcome: "failed", summary: { ...emptySummary(`AI triage failed: ${reason}`), ...counts } };
  }

  const saved = await save(admin, work, output);
  console.log(
    `[agent] triage wrote ${saved.tasksCreated} prep tasks and ${saved.draftsCreated} drafts`,
  );

  return { outcome: "ok", summary: { ran: true, message: null, ...counts, ...saved } };
}
