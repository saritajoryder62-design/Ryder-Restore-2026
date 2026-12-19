import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const results: Record<string, { data: unknown; error: { message: string } | null }> = {};
const selected: Record<string, string> = {};

vi.mock("@/lib/supabase/admin", () => ({
  adminConfigured: () => true,
  createAdminClient: () => ({
    from(table: string) {
      const query = {
        select: (columns: string) => ((selected[table] = columns), query),
        gte: () => query,
        order: () => query,
        limit: async () => results[table],
      };
      return query;
    },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { GET } from "@/app/api/stats/route";

const call = (authorization?: string) =>
  GET(new Request("http://localhost/api/stats", { headers: authorization ? { authorization } : {} }));

beforeEach(() => {
  vi.stubEnv("STATS_KEY", "stats-secret");
  vi.stubEnv("CRON_SECRET", "cron-secret");
  results.page_view_daily = {
    data: [
      { day: "2026-12-18", views: 2 },
      { day: "2026-12-17", views: 1 },
      { day: "2026-12-18", views: 3 },
    ],
    error: null,
  };
  results.agent_runs = {
    data: [
      {
        started_at: "2026-12-18T19:20:57Z",
        source: "cron",
        model: "claude-haiku-5-5",
        outcome: "ok",
        est_cost_nzd: "0.0015",
        tasks_created: 1,
        drafts_created: 2,
      },
    ],
    error: null,
  };
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/stats", () => {
  it("refuses a missing key, a wrong key and the cron secret", async () => {
    for (const header of [undefined, "Bearer nope", "stats-secret", "Bearer cron-secret"]) {
      expect((await call(header)).status).toBe(401);
    }
  });

  it("refuses everyone when STATS_KEY is not set", async () => {
    vi.stubEnv("STATS_KEY", "");
    expect((await call("Bearer ")).status).toBe(401);
    expect((await call("Bearer undefined")).status).toBe(401);
  });

  it("adds up the pages per day and returns the runs", async () => {
    const response = await call("Bearer stats-secret");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      pageViews: [
        { day: "2026-12-17", views: 1 },
        { day: "2026-12-18", views: 5 },
      ],
      runs: [
        {
          startedAt: "2026-12-18T19:20:57Z",
          source: "cron",
          model: "claude-haiku-5-5",
          outcome: "ok",
          costNzd: 0.0015,
          tasksCreated: 1,
          draftsCreated: 2,
        },
      ],
    });
  });

  it("never asks for a run's error text", async () => {
    await call("Bearer stats-secret");
    expect(selected.agent_runs).not.toMatch(/error|\*/);
  });

  it("gives a plain 500 when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    results.agent_runs = { data: null, error: { message: "secret detail" } };
    const response = await call("Bearer stats-secret");
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret detail");
  });
});
