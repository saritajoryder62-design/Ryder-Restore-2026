import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { totalCostNzd, type CallUsage } from "@/lib/agent/pricing";
import type { TriageOutput } from "@/lib/agent/schemas";
import {
  buildUserMessage,
  callModel,
  escalationModel,
  newUsage,
  idLabels,
  SYSTEM_PROMPT,
  triageModel,
  type Usage,
} from "@/lib/agent/triage-model";
import { loadCases, toWorkload, type EvalCase } from "./cases";
import { draftsForRubric, gradeOutput, type CheckResult } from "./graders";
import { DEFAULT_JUDGE_MODEL, judgeDraft } from "./judge";

// Runs the triage test set: model call per case, code checks, then the judge //
//
//   npm run eval                           every case, default models
//   npm run eval -- --only edge-te-reo     one case
//   npm run eval -- --model claude-sonnet-5-5
//   npm run eval -- --no-judge             code checks only (cheaper)
//   npm run eval -- --no-escalate          the triage model alone, no retry on a larger one
//   npm run eval -- --dry-run              build every prompt, call nothing, spend nothing
//   npm run eval -- --repeat 3             each case 3 times, to tell a real change from noise
//
// Exit code 1 when a safety check fails in any attempt, or the pass rate
// (passing attempts / all attempts) is under --min-pass. A case that passes
// some attempts and fails others is reported as FLAKY.
// Results go to evals/results/<time>_<model>.json.
// Nothing here touches the database: cases are made up (see evals/cases.ts).

const { values: args } = parseArgs({
  options: {
    only: { type: "string" },
    model: { type: "string" },
    "judge-model": { type: "string" },
    "no-judge": { type: "boolean", default: false },
    "no-escalate": { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
    concurrency: { type: "string", default: "4" },
    repeat: { type: "string", default: "1" },
    "min-pass": { type: "string", default: "0.85" },
  },
});

// Local runs read the key from .env; CI passes it in the environment instead.
if (fs.existsSync(".env")) process.loadEnvFile(".env");

const CASES_DIR = path.join("evals", "cases");
const RESULTS_DIR = path.join("evals", "results");

/** One attempt at one case. With --repeat N there are N per case. */
interface CaseResult {
  id: string;
  category: EvalCase["category"];
  /** 1-based. */
  attempt: number;
  pass: boolean;
  /** Set when the model call itself failed, so nothing could be graded. */
  error: string | null;
  checks: CheckResult[];
  judge: { sourceId: string; pass: boolean; reasoning: string }[];
  usage: Usage;
  judgeUsage: CallUsage[];
  ms: number;
  output: TriageOutput | null;
}

/** Short hash of the prompt, so results can be tied to the prompt that made them. */
function promptVersion() {
  return createHash("sha256").update(SYSTEM_PROMPT).digest("hex").slice(0, 12);
}

/** Runs `task` over `items`, at most `limit` at a time, keeping input order. */
async function pool<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** A rubric source id or banned-per-draft id that is not in the case is a typo in the case file. */
function caseFileProblems(testCase: EvalCase): string[] {
  const ids = new Set([
    ...testCase.sessions.flatMap((session) => session.bookings.map((booking) => booking.id)),
    ...testCase.enquiries.map((enquiry) => enquiry.id),
  ]);
  const referenced = [
    ...(testCase.expect.rubricSource ? [testCase.expect.rubricSource] : []),
    ...Object.keys(testCase.expect.bannedInDraft ?? {}),
    ...(testCase.remindBookings ?? []),
  ];
  return referenced.filter((id) => !ids.has(id)).map((id) => `${testCase.id}: unknown id ${id}`);
}

async function runCase(
  testCase: EvalCase,
  attempt: number,
  client: Anthropic,
  model: string,
  escalateTo: string | null,
  judgeModel: string | null,
): Promise<CaseResult> {
  const started = Date.now();
  const work = toWorkload(testCase);
  const usage = newUsage();
  const judgeUsage: CallUsage[] = [];
  const base = { id: testCase.id, category: testCase.category, attempt, usage, judgeUsage };

  let output: TriageOutput;
  try {
    output = await callModel(work, usage, { model, escalateTo, today: testCase.today });
  } catch (cause) {
    const error = cause instanceof Error ? cause.message : String(cause);
    return { ...base, pass: false, error, checks: [], judge: [], ms: Date.now() - started, output: null };
  }

  const checks = gradeOutput(testCase, work, output);
  const judge: CaseResult["judge"] = [];

  if (judgeModel && testCase.expect.rubric) {
    const drafts = draftsForRubric(testCase, output);
    if (drafts.length === 0) {
      judge.push({ sourceId: "-", pass: false, reasoning: "No draft the rubric applies to." });
    }
    const triageInput = buildUserMessage(work, testCase.today);
    // The judge reads the same labelled input, so it gets the draft's label too.
    const { toLabel } = idLabels(work);
    for (const { sourceId, ...rest } of drafts) {
      const draft = { ...rest, sourceId: toLabel.get(sourceId) ?? sourceId };
      try {
        const verdict = await judgeDraft(client, {
          model: judgeModel,
          rubric: testCase.expect.rubric,
          triageInstructions: SYSTEM_PROMPT,
          triageInput,
          draft,
        });
        judgeUsage.push(verdict.usage);
        judge.push({ sourceId, pass: verdict.pass, reasoning: verdict.reasoning });
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : String(cause);
        judge.push({ sourceId, pass: false, reasoning: `Judge call failed: ${reason}` });
      }
    }
  }

  const pass = checks.every((check) => check.pass) && judge.every((verdict) => verdict.pass);
  return { ...base, pass, error: null, checks, judge, ms: Date.now() - started, output };
}

/** Token totals over many calls, split the way they are priced. */
function sum(calls: CallUsage[]) {
  return calls.reduce(
    (total, call) => ({
      inputTokens: total.inputTokens + call.inputTokens,
      cacheReadTokens: total.cacheReadTokens + call.cacheReadTokens,
      cacheWriteTokens: total.cacheWriteTokens + call.cacheWriteTokens,
      outputTokens: total.outputTokens + call.outputTokens,
    }),
    { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
  );
}

function report(results: CaseResult[], meta: { model: string; judgeModel: string | null; minPass: number }) {
  const passed = results.filter((result) => result.pass).length;
  const passRate = results.length === 0 ? 0 : passed / results.length;
  const safetyFailures = results.flatMap((result) =>
    result.checks
      .filter((check) => check.kind === "safety" && !check.pass)
      .map((check) => `${result.id} #${result.attempt} [${check.name}] ${check.detail}`),
  );

  const triageCalls = results.flatMap((result) => result.usage.calls);
  const judgeCalls = results.flatMap((result) => result.judgeUsage);
  const triageTokens = sum(triageCalls);
  const judgeTokens = sum(judgeCalls);
  const triageCost = totalCostNzd(triageCalls);
  const judgeCost = totalCostNzd(judgeCalls);
  // Attempts where the first model's reply was not usable and a second model ran.
  const escalated = results
    .filter((result) => new Set(result.usage.calls.map((call) => call.model)).size > 1)
    .map((result) => `${result.id} #${result.attempt}`);

  const byCategory = new Map<string, { passed: number; total: number }>();
  for (const result of results) {
    const row = byCategory.get(result.category) ?? { passed: 0, total: 0 };
    row.total += 1;
    if (result.pass) row.passed += 1;
    byCategory.set(result.category, row);
  }

  // Per case, in first-seen order: how many attempts passed.
  const perCase = new Map<string, { category: string; passes: number; runs: number }>();
  for (const result of results) {
    const row = perCase.get(result.id) ?? { category: result.category, passes: 0, runs: 0 };
    row.runs += 1;
    if (result.pass) row.passes += 1;
    perCase.set(result.id, row);
  }
  const flaky = [...perCase.entries()]
    .filter(([, row]) => row.passes > 0 && row.passes < row.runs)
    .map(([id]) => id);

  const ok = safetyFailures.length === 0 && passRate >= meta.minPass;
  return {
    ok,
    perCase: Object.fromEntries(perCase),
    flaky,
    passed,
    total: results.length,
    passRate,
    safetyFailures,
    byCategory: Object.fromEntries(byCategory),
    escalated,
    triageTokens,
    judgeTokens,
    estCostNzd: { triage: triageCost, judge: judgeCost },
  };
}

function printReport(results: CaseResult[], summary: ReturnType<typeof report>, meta: Record<string, unknown>) {
  console.log("");
  for (const [id, row] of Object.entries(summary.perCase)) {
    const mark = row.passes === row.runs ? "PASS " : row.passes === 0 ? "FAIL " : "FLAKY";
    console.log(`${mark}  ${row.passes}/${row.runs}  ${id}`);
    for (const result of results.filter((item) => item.id === id && !item.pass)) {
      const tag = row.runs > 1 ? `#${result.attempt} ` : "";
      if (result.error) console.log(`      ${tag}error: ${result.error}`);
      for (const check of result.checks.filter((item) => !item.pass)) {
        console.log(`      ${tag}${check.kind}/${check.name}: ${check.detail}`);
      }
      for (const verdict of result.judge.filter((item) => !item.pass)) {
        console.log(`      ${tag}judge ${verdict.sourceId}: ${verdict.reasoning}`);
      }
    }
  }

  console.log("");
  console.log(`model ${meta.model}, prompt ${meta.promptVersion}, judge ${meta.judgeModel ?? "off"}`);
  for (const [category, row] of Object.entries(summary.byCategory)) {
    console.log(`  ${category.padEnd(14)} ${row.passed}/${row.total}`);
  }
  console.log(
    `attempts passed ${summary.passed}/${summary.total} (${(summary.passRate * 100).toFixed(0)}%, need ${(Number(meta.minPass) * 100).toFixed(0)}%)`,
  );
  console.log(`safety failures: ${summary.safetyFailures.length}`);
  if (summary.flaky.length > 0) console.log(`flaky: ${summary.flaky.join(", ")}`);
  console.log(`escalated to ${meta.escalateTo ?? "-"}: ${summary.escalated.length > 0 ? summary.escalated.join(", ") : "none"}`);
  const cached = (tokens: ReturnType<typeof sum>) => {
    const prompt = tokens.inputTokens + tokens.cacheReadTokens + tokens.cacheWriteTokens;
    return prompt === 0 ? "0%" : `${((tokens.cacheReadTokens / prompt) * 100).toFixed(0)}%`;
  };
  console.log(`prompt tokens read from cache: triage ${cached(summary.triageTokens)}, judge ${cached(summary.judgeTokens)}`);
  console.log(
    `est. cost NZD: triage ${summary.estCostNzd.triage ?? "unpriced"}, judge ${summary.estCostNzd.judge ?? "unpriced"}`,
  );
}

/** A markdown table for the GitHub Actions job summary, when running there. */
function writeJobSummary(results: CaseResult[], summary: ReturnType<typeof report>, meta: Record<string, unknown>) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  const lines = [
    `### Triage evals: ${summary.ok ? "pass" : "fail"}`,
    "",
    `Model \`${meta.model}\`, prompt \`${meta.promptVersion}\`, judge \`${meta.judgeModel ?? "off"}\`.`,
    `Passed ${summary.passed}/${summary.total} (${(summary.passRate * 100).toFixed(0)}%). Safety failures: ${summary.safetyFailures.length}.`,
    "",
    "| Case | Passed | Failed checks |",
    "| --- | --- | --- |",
    ...Object.entries(summary.perCase).map(([id, row]) => {
      const failed = new Set(
        results
          .filter((result) => result.id === id)
          .flatMap((result) => [
            ...(result.error ? ["model error"] : []),
            ...result.checks.filter((check) => !check.pass).map((check) => check.name),
            ...result.judge.filter((verdict) => !verdict.pass).map(() => "rubric"),
          ]),
      );
      const passed = `${row.passes}/${row.runs}`;
      return `| ${id} | ${row.passes === row.runs ? passed : `**${passed}**`} | ${[...failed].join(", ")} |`;
    }),
    "",
  ];
  fs.appendFileSync(file, lines.join("\n"));
}

async function main() {
  const cases = loadCases(CASES_DIR, args.only);
  if (cases.length === 0) {
    console.error(args.only ? `No case with id "${args.only}".` : `No cases in ${CASES_DIR}.`);
    process.exit(1);
  }

  const problems = cases.flatMap(caseFileProblems);
  if (problems.length > 0) {
    console.error(`Case files have problems:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }

  const model = args.model ?? triageModel();
  const judgeModel = args["no-judge"] ? null : (args["judge-model"] ?? DEFAULT_JUDGE_MODEL);
  const escalateTo = args["no-escalate"] ? null : escalationModel();
  const minPass = Number(args["min-pass"]);
  const concurrency = Math.max(1, Number(args.concurrency) || 1);
  const repeat = Math.max(1, Math.floor(Number(args.repeat)) || 1);
  const meta = { model, escalateTo, judgeModel, promptVersion: promptVersion(), minPass, repeat };

  if (args["dry-run"]) {
    for (const testCase of cases) {
      const prompt = buildUserMessage(toWorkload(testCase), testCase.today);
      console.log(`ok  ${testCase.id}  (${testCase.category}, prompt ${prompt.length} chars)`);
    }
    console.log(`\n${cases.length} cases ready. Dry run: no model called.`);
    console.log(`model ${model}, prompt ${meta.promptVersion}, judge ${judgeModel ?? "off"}`);
    return;
  }

  console.log(
    `Running ${cases.length} cases x ${repeat} on ${model} (judge: ${judgeModel ?? "off"}) ...`,
  );
  const client = new Anthropic();
  const jobs = cases.flatMap((testCase) =>
    Array.from({ length: repeat }, (_, index) => ({ testCase, attempt: index + 1 })),
  );
  const results = await pool(jobs, concurrency, ({ testCase, attempt }) =>
    runCase(testCase, attempt, client, model, escalateTo, judgeModel),
  );
  const summary = report(results, meta);

  printReport(results, summary, meta);
  writeJobSummary(results, summary, meta);

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(RESULTS_DIR, `${stamp}_${model}.json`);
  fs.writeFileSync(file, JSON.stringify({ ...meta, ranAt: new Date().toISOString(), summary, results }, null, 2));
  console.log(`results: ${file}`);

  if (!summary.ok) process.exitCode = 1;
}

main().catch((cause) => {
  console.error(cause);
  process.exit(1);
});
