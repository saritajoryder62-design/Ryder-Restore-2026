// Price table for the triage cost estimate //
// No "server-only" or database import, so the test set in evals/ can use it.

/**
 * Prices for the cost estimate. MANUAL UPDATE NEEDED: nothing checks these
 * against Anthropic's price list, so update them when prices or the exchange
 * rate move. Taken from Anthropic's published prices on 2026-11-29, in USD per
 * million tokens. Haiku 5.5's price is for prompts under 100K tokens, which a
 * triage prompt always is. A model not listed here is logged with no cost.
 *
 * cacheRead is the price of prompt tokens served from the prompt cache. Writing
 * to the cache costs CACHE_WRITE_MULTIPLIER times the input price (5-minute
 * cache, the default).
 */
export const AGENT_PRICING = {
  usdToNzd: 1.7,
  usdPerMillionTokens: {
    "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
    "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
    "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
    "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  } as Record<string, { input: number; output: number; cacheRead: number }>,
} as const;

export const CACHE_WRITE_MULTIPLIER = 1.25;

/** Tokens one model call used, as the API reported them. */
export interface CallUsage {
  model: string;
  /** Prompt tokens billed at the full input price (not cached). */
  inputTokens: number;
  outputTokens: number;
  /** Prompt tokens read from the prompt cache. */
  cacheReadTokens: number;
  /** Prompt tokens written to the prompt cache. */
  cacheWriteTokens: number;
}

/** Every prompt token, cached or not: the size of what the model was sent. */
export function promptTokens(call: CallUsage) {
  return call.inputTokens + call.cacheReadTokens + call.cacheWriteTokens;
}

export function estimateCostNzd(call: CallUsage) {
  const price = AGENT_PRICING.usdPerMillionTokens[call.model];
  if (!price) return null;
  const usd =
    (call.inputTokens * price.input +
      call.cacheWriteTokens * price.input * CACHE_WRITE_MULTIPLIER +
      call.cacheReadTokens * price.cacheRead +
      call.outputTokens * price.output) /
    1_000_000;
  // Four decimal places: a run costs cents, and the column is numeric.
  return Math.round(usd * AGENT_PRICING.usdToNzd * 10_000) / 10_000;
}

/** Cost of several calls together, or null when any of them is unpriced. */
export function totalCostNzd(calls: CallUsage[]) {
  let total = 0;
  for (const call of calls) {
    const cost = estimateCostNzd(call);
    if (cost === null) return null;
    total += cost;
  }
  return Math.round(total * 10_000) / 10_000;
}

/** Reads the token counts off an API response's usage block. */
export function callUsage(
  model: string,
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  },
): CallUsage {
  return {
    model,
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
  };
}
