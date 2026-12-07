import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AgentRun, RunOutcome, RunSource } from "@/lib/agent/schemas";
import {
  promptTokens,
  summariseSpend,
  totalCostNzd,
  type CallUsage,
  type SpendStats,
} from "@/lib/agent/pricing";

// One row in agent_runs per triage run: what ran, what it cost, what it made //
// Written with the service role key. A failed write is logged and ignored, so
// the run log can never be the reason triage itself fails.

// The price table lives in lib/agent/pricing.ts, so the test set in evals/ can
// use it without importing the database client.
export { AGENT_PRICING, estimateCostNzd, totalCostNzd } from "@/lib/agent/pricing";

export interface RunRecord {
  source: RunSource;
  /** The models called, joined with " > " when the reply was escalated. */
  model: string;
  startedAt: string;
  /** Every model call in the run: one, or two when the reply was escalated. */
  calls: CallUsage[];
  tasksCreated: number;
  draftsCreated: number;
  outcome: RunOutcome;
  error: string | null;
}

export async function recordRun(run: RunRecord) {
  try {
    const { error } = await createAdminClient()
      .from("agent_runs")
      .insert({
        source: run.source,
        model: run.model,
        started_at: run.startedAt,
        finished_at: new Date().toISOString(),
        // input_tokens counts every prompt token, cached or not; the cost
        // below prices the cached ones at the cache rate.
        input_tokens: run.calls.reduce((sum, call) => sum + promptTokens(call), 0),
        output_tokens: run.calls.reduce((sum, call) => sum + call.outputTokens, 0),
        est_cost_nzd: totalCostNzd(run.calls),
        tasks_created: run.tasksCreated,
        drafts_created: run.draftsCreated,
        outcome: run.outcome,
        error: run.error?.slice(0, 2000) ?? null,
      });
    // 42P01 / PGRST205: agent_audit.sql has not been run yet.
    if (error) console.warn("[agent] could not log the triage run:", error.code, error.message);
  } catch (cause) {
    console.warn("[agent] could not log the triage run:", cause);
  }
}

interface RunRow {
  id: string;
  source: RunSource;
  model: string;
  started_at: string;
  finished_at: string | null;
  input_tokens: number;
  output_tokens: number;
  est_cost_nzd: number | string | null;
  tasks_created: number;
  drafts_created: number;
  outcome: RunOutcome;
  error: string | null;
}

// Runs and cost over the last 30 days. Null when the table is not there yet //
export async function getSpendStats(
  admin: ReturnType<typeof createAdminClient>,
): Promise<SpendStats | null> {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("agent_runs")
    .select("model, input_tokens, est_cost_nzd")
    .gte("started_at", since)
    .limit(5000);

  if (error) return null;

  return summariseSpend(
    ((data ?? []) as Pick<RunRow, "model" | "input_tokens" | "est_cost_nzd">[]).map((row) => ({
      model: row.model,
      inputTokens: row.input_tokens,
      // PostgREST returns numeric as a string, to keep its precision.
      estCostNzd: row.est_cost_nzd === null ? null : Number(row.est_cost_nzd),
    })),
  );
}

// The newest runs for the dashboard. Null when the table is not there yet //
export async function getRecentRuns(
  admin: ReturnType<typeof createAdminClient>,
  limit = 10,
): Promise<AgentRun[] | null> {
  const { data, error } = await admin
    .from("agent_runs")
    .select(
      "id, source, model, started_at, finished_at, input_tokens, output_tokens, est_cost_nzd, tasks_created, drafts_created, outcome, error",
    )
    .order("started_at", { ascending: false })
    .limit(limit);

  if (error) return null;

  return ((data ?? []) as RunRow[]).map((row) => ({
    id: row.id,
    source: row.source,
    model: row.model,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    // PostgREST returns numeric as a string, to keep its precision.
    estCostNzd: row.est_cost_nzd === null ? null : Number(row.est_cost_nzd),
    tasksCreated: row.tasks_created,
    draftsCreated: row.drafts_created,
    outcome: row.outcome,
    error: row.error,
  }));
}
