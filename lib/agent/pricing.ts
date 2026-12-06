// Price table for the triage cost estimate //
// No "server-only" or database import, so the test set in evals/ can use it.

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
