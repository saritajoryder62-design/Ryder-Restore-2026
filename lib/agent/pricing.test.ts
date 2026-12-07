import { describe, expect, it } from "vitest";
import { callUsage, estimateCostNzd, promptTokens, totalCostNzd } from "@/lib/agent/pricing";

// Cached prompt tokens are priced at the cache rates, not the full input rate. //

const call = (fields: Partial<Parameters<typeof estimateCostNzd>[0]>) => ({
  model: "claude-sonnet-5-5",
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...fields,
});

describe("estimateCostNzd", () => {
  it("prices uncached input and output at the list price", () => {
    // 1M in at US$2 + 1M out at US$10 = US$12 = NZ$20.40
    expect(estimateCostNzd(call({ inputTokens: 1_000_000, outputTokens: 1_000_000 }))).toBe(20.4);
  });

  it("prices cache writes at 1.25x input and cache reads at the read price", () => {
    // 1M written at US$2.50 + 1M read at US$0.10 = US$2.60 = NZ$4.42
    expect(estimateCostNzd(call({ cacheWriteTokens: 1_000_000, cacheReadTokens: 1_000_000 }))).toBe(4.42);
  });

  it("returns null for a model with no price", () => {
    expect(estimateCostNzd(call({ model: "unknown" }))).toBeNull();
    expect(totalCostNzd([call({}), call({ model: "unknown" })])).toBeNull();
  });

  it("adds up several calls", () => {
    expect(totalCostNzd([call({ inputTokens: 1_000_000 }), call({ outputTokens: 1_000_000 })])).toBe(20.4);
  });
});

describe("callUsage", () => {
  it("reads the cache fields, treating missing ones as zero", () => {
    const usage = callUsage("m", { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 90 });
    expect(usage).toEqual({ model: "m", inputTokens: 10, outputTokens: 5, cacheReadTokens: 90, cacheWriteTokens: 0 });
    expect(promptTokens(usage)).toBe(100);
  });
});
