import { z } from "zod";
import { SEATS_PER_SESSION } from "@/lib/data";
import type { SpendStats } from "@/lib/agent/pricing";

// Shared shapes for the agent pipeline: API inputs, AI output, queue rows //
// No "server-only" here on purpose: the dashboard panel imports the types.

// Trimmed and lower-cased before it is checked, the way the booking form does it //
const EmailSchema = z.string().trim().toLowerCase().pipe(z.email());

// Booking and enquiry inputs — the same rules as startCheckout() in app/actions.ts //
export const BookingInputSchema = z.object({
  sessionId: z.string().min(1),
  name: z.string().trim().min(2).max(120),
  email: EmailSchema,
  phone: z
    .string()
    .trim()
    .refine((value) => value.replace(/\D/g, "").length >= 8, "Add a contact number."),
  seats: z.number().int().min(1).max(SEATS_PER_SESSION),
});

export const EnquiryInputSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  customerEmail: EmailSchema,
  message: z.string().trim().min(5).max(4000),
  isSynthetic: z.boolean().default(false),
});
export type EnquiryInput = z.input<typeof EnquiryInputSchema>;

// Route bodies //
export const TriageRequestSchema = z.object({
  runSyntheticCheck: z.boolean().default(true),
});

export const SendDraftSchema = z.object({
  draftId: z.uuid(),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10000),
});

export const UpdateStatusSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("prep_task"),
    id: z.uuid(),
    status: z.enum(["todo", "done"]),
  }),
  z.object({
    kind: z.literal("email_draft"),
    id: z.uuid(),
    status: z.literal("dismissed"),
  }),
]);

// Page views: only the site's own public pages are counted, so the public //
// endpoint cannot be used to fill the table with made-up paths. //
export const PUBLIC_PATHS = [
  "/",
  "/book",
  "/book/confirmed",
  "/manage",
  "/account",
  "/privacy",
  "/terms",
] as const;

export const PageViewSchema = z.object({
  path: z.enum(PUBLIC_PATHS),
});

export interface PageViewStats {
  today: number;
  last7Days: number;
  last30Days: number;
  /** Busiest pages over the last 30 days, most viewed first. */
  topPages: { path: string; views: number }[];
}

// What the model must return. Kept to plain strings and enums so it fits the //
// structured-output JSON schema; lengths are enforced after parsing instead. //
export const TriageOutputSchema = z.object({
  prepTasks: z.array(
    z.object({
      sessionId: z.string(),
      bookingId: z.string().nullable(),
      title: z.string(),
      notes: z.string(),
      priority: z.enum(["high", "normal"]),
    }),
  ),
  emailDrafts: z.array(
    z.object({
      kind: z.enum(["booking", "enquiry"]),
      sourceId: z.string(),
      subject: z.string(),
      body: z.string(),
      summary: z.string(),
    }),
  ),
});
export type TriageOutput = z.infer<typeof TriageOutputSchema>;

// Health check result //
export const HealthCheckItemSchema = z.object({
  name: z.string(),
  result: z.enum(["pass", "fail", "skip"]),
  detail: z.string(),
});
export type HealthCheckItem = z.infer<typeof HealthCheckItemSchema>;

export interface HealthCheck {
  status: "ok" | "degraded" | "failed";
  checks: HealthCheckItem[];
  createdAt: string;
}

// Queue rows as the dashboard panel holds them //
export interface PrepTask {
  id: string;
  title: string;
  notes: string;
  priority: "high" | "normal";
  status: "todo" | "done";
  /** "Hamurana Reserve · Thu 3 Dec · 6:30 am", or "" when the session is gone. */
  sessionLabel: string;
}

export interface EmailDraft {
  id: string;
  customerName: string;
  customerEmail: string;
  subject: string;
  body: string;
  summary: string;
  isSynthetic: boolean;
  /** Reminder for a booking, or a reply to an enquiry. */
  kind: "booking" | "enquiry";
  /** Booking drafts: the session it is about, "Hamurana Reserve · Thu 3 Dec · 6:30 am". */
  sessionLabel: string;
  /** When the draft was written. */
  createdAt: string;
}

// Triage run log (agent_runs) //
export type RunSource = "cron" | "manual";
export type RunOutcome = "ok" | "nothing_to_do" | "not_configured" | "failed";

export interface AgentRun {
  id: string;
  source: RunSource;
  model: string;
  startedAt: string;
  finishedAt: string | null;
  inputTokens: number;
  outputTokens: number;
  /** Estimate from the price table in lib/agent/runs.ts; null for an unpriced model. */
  estCostNzd: number | null;
  tasksCreated: number;
  draftsCreated: number;
  outcome: RunOutcome;
  error: string | null;
}

/** What the admin did with real customers' drafts over the last 30 days. */
export interface ApprovalStats {
  /** Drafts approved or dismissed since the audit columns were added. */
  decided: number;
  sentAsDrafted: number;
  sentEdited: number;
  dismissed: number;
}

export interface AgentQueue {
  /** False until supabase/migrations/agent_pipeline.sql has been run. */
  ready: boolean;
  /** Why the queue is not ready, in words for the admin. */
  notice: string | null;
  tasks: PrepTask[];
  drafts: EmailDraft[];
  lastCheck: HealthCheck | null;
  /** Null until supabase/migrations/page_views.sql has been run. */
  pageViews: PageViewStats | null;
  /** Null until supabase/migrations/agent_audit.sql has been run. */
  approvals: ApprovalStats | null;
  /** Newest first. Null until supabase/migrations/agent_audit.sql has been run. */
  runs: AgentRun[] | null;
  /** Triage runs and cost over the last 30 days. Null like runs. */
  spend: SpendStats | null;
}

export interface TriageSummary {
  ran: boolean;
  /** Set when triage was skipped or failed: missing key, model error. */
  message: string | null;
  sessionsConsidered: number;
  bookingsConsidered: number;
  enquiriesConsidered: number;
  tasksCreated: number;
  draftsCreated: number;
}
