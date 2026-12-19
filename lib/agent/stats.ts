import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { RunOutcome, RunSource } from "@/lib/agent/schemas";
import { addDays, nzToday } from "@/lib/utils";

// What /api/stats sends to the owner's dashboard //
// Columns are listed by name on purpose: a run's error text can quote a
// customer's enquiry, so it is left out.

export interface Stats {
  /** New Zealand days, oldest first. Days with no views are left out. */
  pageViews: { day: string; views: number }[];
  /** Triage runs, newest first. */
  runs: {
    startedAt: string;
    source: RunSource;
    model: string;
    outcome: RunOutcome;
    costNzd: number | null;
    tasksCreated: number;
    draftsCreated: number;
  }[];
}

export async function getStats(): Promise<Stats | null> {
  const admin = createAdminClient();
  const since = addDays(nzToday(), -29);

  const [views, runs] = await Promise.all([
    admin.from("page_view_daily").select("day, views").gte("day", since).limit(5000),
    admin
      .from("agent_runs")
      .select("started_at, source, model, outcome, est_cost_nzd, tasks_created, drafts_created")
      .gte("started_at", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString())
      .order("started_at", { ascending: false })
      .limit(500),
  ]);

  const error = views.error ?? runs.error;
  if (error) {
    console.error("[stats] could not be read:", error.message);
    return null;
  }

  // The view has one row per page per day. Add the pages together.
  const perDay = new Map<string, number>();
  for (const row of (views.data ?? []) as { day: string; views: number }[]) {
    perDay.set(row.day, (perDay.get(row.day) ?? 0) + row.views);
  }

  return {
    pageViews: [...perDay.entries()]
      .map(([day, count]) => ({ day, views: count }))
      .sort((a, b) => a.day.localeCompare(b.day)),
    runs: (runs.data ?? []).map((row) => ({
      startedAt: row.started_at,
      source: row.source,
      model: row.model,
      outcome: row.outcome,
      // PostgREST returns numeric as a string, to keep its precision.
      costNzd: row.est_cost_nzd === null ? null : Number(row.est_cost_nzd),
      tasksCreated: row.tasks_created,
      draftsCreated: row.drafts_created,
    })),
  };
}
