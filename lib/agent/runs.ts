import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AgentRun, RunOutcome, RunSource } from "@/lib/agent/schemas";

// One row in agent_runs per triage run: what ran, what it cost, what it made //
// Written with the service role key. A failed write is logged and ignored, so
// the run log can never be the reason triage itself fails.

/**
 * Prices for the cost estimate. MANUAL UPDATE NEEDED: nothing checks these
 * against Anthropic's price list, so update them when prices or the exchange
 * rate move. Taken from Anthropic's published prices on 2026-11-29, in USD per
 * million tokens. Haiku 5.5's price is for prompts under 100K tokens, which a
 * triage prompt always is. A model not listed here is logged with no cost.
 */
export const AGENT_PRICING = {
  usdToNzd: 1.7,
  usdPerMillionTokens: {
    "claude-fable-5-2": { input: 8, output: 40 },
    "claude-opus-5-5": { input: 4, output: 20 },
    "claude-sonnet-5-5": { input: 2, output: 10 },
    "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  } as Record<string, { input: number; output: number }>,
} as const;

export function estimateCostNzd(model: string, inputTokens: number, outputTokens: number) {
  const price = AGENT_PRICING.usdPerMillionTokens[model];
  if (!price) return null;
  const usd = (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
  // Four decimal places: a run costs cents, and the column is numeric.
  return Math.round(usd * AGENT_PRICING.usdToNzd * 10_000) / 10_000;
}

export interface RunRecord {
  source: RunSource;
  model: string;
  startedAt: string;
  inputTokens: number;
  outputTokens: number;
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
        input_tokens: run.inputTokens,
        output_tokens: run.outputTokens,
        est_cost_nzd: estimateCostNzd(run.model, run.inputTokens, run.outputTokens),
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
