import "server-only";
import { z } from "zod";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import { getRecentRuns, getSpendStats } from "@/lib/agent/runs";
import {
  HealthCheckItemSchema,
  type AgentQueue,
  type ApprovalStats,
  type EmailDraft,
  type HealthCheck,
  type PageViewStats,
  type PrepTask,
} from "@/lib/agent/schemas";
import { addDays, nzToday } from "@/lib/utils";
import { HOUR_MS, sessionLabel } from "@/lib/agent/time";

// What the dashboard panel shows: open tasks, pending drafts, last health check //
// Reads with the service role key. Callers must have checked for an admin first.

const NOT_SET_UP =
  "The agent tables are not in the database yet. Run supabase/migrations/agent_pipeline.sql in the Supabase SQL editor.";

function notReady(notice: string): AgentQueue {
  return {
    ready: false,
    notice,
    tasks: [],
    drafts: [],
    lastCheck: null,
    pageViews: null,
    approvals: null,
    runs: null,
    spend: null,
  };
}

interface TaskRow {
  id: string;
  title: string;
  notes: string;
  priority: PrepTask["priority"];
  status: PrepTask["status"];
  sessions: { date: string; start_time: string; locations: { name: string } | null } | null;
}

interface DraftRow {
  id: string;
  customer_name: string;
  customer_email: string;
  draft_subject: string;
  draft_body: string;
  ai_summary: string;
  is_synthetic: boolean;
  booking_id: string | null;
  created_at: string;
  bookings: { sessions: TaskRow["sessions"] } | null;
}

function labelFor(session: TaskRow["sessions"]) {
  if (!session) return "";
  return sessionLabel(session.locations?.name ?? "Session", session.date, String(session.start_time));
}

// Page views, from the per-day view. Null when page_views.sql has not been run //
async function getPageViews(admin: ReturnType<typeof createAdminClient>): Promise<PageViewStats | null> {
  const today = nzToday();
  const { data, error } = await admin
    .from("page_view_daily")
    .select("day, path, views")
    .gte("day", addDays(today, -29))
    .limit(5000);

  if (error) return null;

  const rows = (data ?? []) as { day: string; path: string; views: number }[];
  const weekStart = addDays(today, -6);
  const perPage = new Map<string, number>();
  const stats: PageViewStats = { today: 0, last7Days: 0, last30Days: 0, topPages: [] };

  for (const row of rows) {
    stats.last30Days += row.views;
    if (row.day >= weekStart) stats.last7Days += row.views;
    if (row.day === today) stats.today += row.views;
    perPage.set(row.path, (perPage.get(row.path) ?? 0) + row.views);
  }

  stats.topPages = [...perPage.entries()]
    .map(([path, views]) => ({ path, views }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 5);

  return stats;
}

// Approve / edit / dismiss rates for real customers. Null before agent_audit.sql //
// Only drafts decided after the audit columns existed are counted: an older
// sent draft has no approved_by, and its AI text was overwritten by the edit,
// so there is no telling whether it was changed.
async function getApprovalStats(
  admin: ReturnType<typeof createAdminClient>,
): Promise<ApprovalStats | null> {
  const since = new Date(Date.now() - 30 * 24 * HOUR_MS).toISOString();
  const { data, error } = await admin
    .from("email_drafts")
    .select("status, edited, approved_by, dismissed_by")
    .eq("is_synthetic", false)
    .in("status", ["sent", "dismissed"])
    .or(`sent_at.gte.${since},dismissed_at.gte.${since}`)
    .limit(5000);

  if (error) return null;

  const stats: ApprovalStats = { decided: 0, sentAsDrafted: 0, sentEdited: 0, dismissed: 0 };
  for (const row of (data ?? []) as {
    status: string;
    edited: boolean;
    approved_by: string | null;
    dismissed_by: string | null;
  }[]) {
    if (row.status === "sent" && row.approved_by) {
      if (row.edited) stats.sentEdited += 1;
      else stats.sentAsDrafted += 1;
    } else if (row.status === "dismissed" && row.dismissed_by) {
      stats.dismissed += 1;
    } else {
      continue;
    }
    stats.decided += 1;
  }
  return stats;
}

export async function getAgentQueue(): Promise<AgentQueue> {
  if (!adminConfigured()) {
    return notReady("The agent queue needs SUPABASE_SERVICE_ROLE_KEY set on the server.");
  }

  const admin = createAdminClient();
  // Ticked-off tasks stay on the list for a day, so a mis-click can be undone.
  const doneSince = new Date(Date.now() - 24 * HOUR_MS).toISOString();

  const [tasksResult, draftsResult, checkResult, pageViews, approvals, runs, spend] = await Promise.all([
    admin
      .from("prep_tasks")
      .select("id, title, notes, priority, status, sessions(date, start_time, locations(name))")
      .or(`status.eq.todo,created_at.gte.${doneSince}`)
      .order("created_at")
      .limit(200),
    admin
      .from("email_drafts")
      .select(
        "id, customer_name, customer_email, draft_subject, draft_body, ai_summary, is_synthetic, booking_id, created_at, bookings(sessions(date, start_time, locations(name)))",
      )
      .eq("status", "pending")
      .order("created_at")
      .limit(100),
    admin
      .from("agent_health_checks")
      .select("status, checks, created_at")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    getPageViews(admin),
    getApprovalStats(admin),
    getRecentRuns(admin),
    getSpendStats(admin),
  ]);

  const failed = tasksResult.error ?? draftsResult.error ?? checkResult.error;
  if (failed) {
    console.warn("[agent] queue read failed:", failed.code, failed.message);
    return notReady(NOT_SET_UP);
  }

  const tasks = ((tasksResult.data ?? []) as unknown as TaskRow[])
    .map((row) => ({
      row,
      sortKey: row.sessions ? `${row.sessions.date}T${row.sessions.start_time}` : "9999",
    }))
    // Soonest session first; the database order (created_at) breaks ties.
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
    .map(({ row }): PrepTask => ({
      id: row.id,
      title: row.title,
      notes: row.notes,
      priority: row.priority,
      status: row.status,
      sessionLabel: labelFor(row.sessions),
    }));

  const drafts = ((draftsResult.data ?? []) as unknown as DraftRow[]).map(
    (row): EmailDraft => ({
      id: row.id,
      customerName: row.customer_name,
      customerEmail: row.customer_email,
      subject: row.draft_subject,
      body: row.draft_body,
      summary: row.ai_summary,
      isSynthetic: row.is_synthetic,
      kind: row.booking_id ? "booking" : "enquiry",
      sessionLabel: labelFor(row.bookings?.sessions ?? null),
      createdAt: row.created_at,
    }),
  );

  let lastCheck: HealthCheck | null = null;
  if (checkResult.data) {
    const checks = z.array(HealthCheckItemSchema).safeParse(checkResult.data.checks);
    lastCheck = {
      status: checkResult.data.status as HealthCheck["status"],
      checks: checks.success ? checks.data : [],
      createdAt: checkResult.data.created_at as string,
    };
  }

  return { ready: true, notice: null, tasks, drafts, lastCheck, pageViews, approvals, runs, spend };
}
