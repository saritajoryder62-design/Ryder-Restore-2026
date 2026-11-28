import "server-only";
import { z } from "zod";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import {
  HealthCheckItemSchema,
  type AgentQueue,
  type EmailDraft,
  type HealthCheck,
  type PrepTask,
} from "@/lib/agent/schemas";
import { HOUR_MS, sessionLabel } from "@/lib/agent/time";

// What the dashboard panel shows: open tasks, pending drafts, last health check //
// Reads with the service role key. Callers must have checked for an admin first.

const NOT_SET_UP =
  "The agent tables are not in the database yet. Run supabase/migrations/agent_pipeline.sql in the Supabase SQL editor.";

function notReady(notice: string): AgentQueue {
  return { ready: false, notice, tasks: [], drafts: [], lastCheck: null };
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
}

export async function getAgentQueue(): Promise<AgentQueue> {
  if (!adminConfigured()) {
    return notReady("The agent queue needs SUPABASE_SERVICE_ROLE_KEY set on the server.");
  }

  const admin = createAdminClient();
  // Ticked-off tasks stay on the list for a day, so a mis-click can be undone.
  const doneSince = new Date(Date.now() - 24 * HOUR_MS).toISOString();

  const [tasksResult, draftsResult, checkResult] = await Promise.all([
    admin
      .from("prep_tasks")
      .select("id, title, notes, priority, status, sessions(date, start_time, locations(name))")
      .or(`status.eq.todo,created_at.gte.${doneSince}`)
      .order("created_at")
      .limit(200),
    admin
      .from("email_drafts")
      .select(
        "id, customer_name, customer_email, draft_subject, draft_body, ai_summary, is_synthetic, booking_id",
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
      sessionLabel: row.sessions
        ? sessionLabel(
            row.sessions.locations?.name ?? "Session",
            row.sessions.date,
            String(row.sessions.start_time),
          )
        : "",
    }));

  const drafts = ((draftsResult.data ?? []) as DraftRow[]).map(
    (row): EmailDraft => ({
      id: row.id,
      customerName: row.customer_name,
      customerEmail: row.customer_email,
      subject: row.draft_subject,
      body: row.draft_body,
      summary: row.ai_summary,
      isSynthetic: row.is_synthetic,
      kind: row.booking_id ? "booking" : "enquiry",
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

  return { ready: true, notice: null, tasks, drafts, lastCheck };
}
