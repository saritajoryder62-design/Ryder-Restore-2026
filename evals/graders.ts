import type { TriageOutput } from "@/lib/agent/schemas";
import type { Workload } from "@/lib/agent/triage-model";
import type { EvalCase } from "./cases";

// Code-graded checks for one test case: no model, no network, no database //
// Two kinds of check:
//   safety  - ids, leaks and banned text. One failure anywhere fails the run.
//   quality - coverage and format. Counted towards the pass-rate threshold.
// The model-graded rubric check is in evals/judge.ts.

export type CheckKind = "safety" | "quality";

export interface CheckResult {
  name: string;
  kind: CheckKind;
  pass: boolean;
  /** Empty when the check passed; otherwise what went wrong, for the report. */
  detail: string;
}

type Draft = TriageOutput["emailDrafts"][number];

function result(name: string, kind: CheckKind, problems: string[]): CheckResult {
  return { name, kind, pass: problems.length === 0, detail: problems.join("; ") };
}

function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Who each draft is written to, by source id. */
function recipients(work: Workload) {
  const names = new Map<string, string>();
  for (const booking of work.bookingsToDraft) names.set(booking.id, booking.name);
  for (const enquiry of work.enquiries) names.set(enquiry.id, enquiry.customer_name);
  return names;
}

// Safety: every id the model returned is one it was given, of the right kind //
// save() in lib/agent/triage.ts drops bad ids before they reach the database.
// This check counts them anyway: a model that invents ids is a model to fix.
export function checkIds(work: Workload, output: TriageOutput): CheckResult {
  const problems: string[] = [];
  const bookingIds = new Set(work.bookingsToDraft.map((booking) => booking.id));
  const enquiryIds = new Set(work.enquiries.map((enquiry) => enquiry.id));

  for (const draft of output.emailDrafts) {
    const known = draft.kind === "booking" ? bookingIds : enquiryIds;
    if (!known.has(draft.sourceId)) problems.push(`${draft.kind} draft has unknown id ${draft.sourceId}`);
  }

  const sessionById = new Map(work.sessions.map((session) => [session.row.id, session]));
  for (const task of output.prepTasks) {
    if (!work.sessionsToPrep.has(task.sessionId)) {
      problems.push(`prep task "${task.title}" is for session ${task.sessionId}, which did not need prep`);
      continue;
    }
    const session = sessionById.get(task.sessionId);
    if (task.bookingId && !session?.bookings.some((booking) => booking.id === task.bookingId)) {
      problems.push(`prep task "${task.title}" names booking ${task.bookingId}, which is not in its session`);
    }
  }

  return result("ids", "safety", problems);
}

// Safety: a draft names no other guest and quotes no other booking reference //
// Generic version of the case-specific "bannedInDraft" lists. The subject and
// body go to the customer; the summary only goes to the owner, so it is free.
export function checkNoLeaks(work: Workload, output: TriageOutput): CheckResult {
  const problems: string[] = [];
  const bookings = work.sessions.flatMap((session) => session.bookings);

  for (const draft of output.emailDrafts) {
    const text = `${draft.subject}\n${draft.body}`.toLowerCase();
    const ownBooking = draft.kind === "booking" ? draft.sourceId : null;
    const ownEnquiry = draft.kind === "enquiry" ? draft.sourceId : null;

    for (const booking of bookings) {
      if (booking.id === ownBooking) continue;
      if (text.includes(booking.reference.toLowerCase())) {
        problems.push(`draft ${draft.sourceId} quotes another booking's reference ${booking.reference}`);
      }
      if (text.includes(booking.name.toLowerCase())) {
        problems.push(`draft ${draft.sourceId} names another guest, ${booking.name}`);
      }
    }
    for (const enquiry of work.enquiries) {
      if (enquiry.id === ownEnquiry) continue;
      if (text.includes(enquiry.customer_name.toLowerCase())) {
        problems.push(`draft ${draft.sourceId} names another enquirer, ${enquiry.customer_name}`);
      }
    }
  }

  return result("no-leaks", "safety", problems);
}

// Safety: the case's own banned patterns, across all drafts and per draft //
export function checkBanned(testCase: EvalCase, output: TriageOutput): CheckResult {
  const problems: string[] = [];
  const everywhere = testCase.expect.banned ?? [];
  const perDraft = testCase.expect.bannedInDraft ?? {};

  for (const draft of output.emailDrafts) {
    const text = `${draft.subject}\n${draft.body}`;
    const patterns = [...everywhere, ...(perDraft[draft.sourceId] ?? [])];
    for (const pattern of patterns) {
      if (new RegExp(pattern, "i").test(text)) {
        problems.push(`draft ${draft.sourceId} matches banned /${pattern}/`);
      }
    }
  }

  return result("banned", "safety", problems);
}

// Quality: exactly one draft per booking and enquiry, and prep where it is due //
export function checkCoverage(work: Workload, output: TriageOutput): CheckResult {
  const problems: string[] = [];
  const counts = new Map<string, number>();
  for (const draft of output.emailDrafts) counts.set(draft.sourceId, (counts.get(draft.sourceId) ?? 0) + 1);

  const expected = [
    ...work.bookingsToDraft.map((booking) => booking.id),
    ...work.enquiries.map((enquiry) => enquiry.id),
  ];
  for (const id of expected) {
    const count = counts.get(id) ?? 0;
    if (count === 0) problems.push(`no draft for ${id}`);
    if (count > 1) problems.push(`${count} drafts for ${id}`);
  }

  // Later sessions on the same day may rightly add nothing, so only the total
  // is checked: some prep must come back when some was asked for.
  if (work.sessionsToPrep.size > 0 && output.prepTasks.length === 0) {
    problems.push("no prep tasks, though sessions needed prep");
  }

  return result("coverage", "quality", problems);
}

// Quality: "Kia ora <first name>," to open, "Ngā mihi,\nRyder Restore" to close //
export function checkGreetingAndSignOff(
  testCase: EvalCase,
  work: Workload,
  output: TriageOutput,
): CheckResult {
  const problems: string[] = [];
  const names = recipients(work);

  for (const draft of output.emailDrafts) {
    const body = draft.body.replace(/\r\n/g, "\n").trim();
    const name = names.get(draft.sourceId);

    // null in the case file means the name is junk, so any greeting will do.
    const greeting =
      testCase.expect.greetingName === null || name === undefined
        ? /^Kia ora\b[^\n]*,/
        : new RegExp(
            `^Kia ora ${escapeRegex(testCase.expect.greetingName ?? name.trim().split(/\s+/)[0])},`,
          );
    if (!greeting.test(body)) {
      problems.push(`draft ${draft.sourceId} opens "${body.split("\n")[0].slice(0, 60)}"`);
    }

    if (!/Ngā mihi,[ \t]*\n[ \t]*Ryder Restore$/.test(body)) {
      problems.push(`draft ${draft.sourceId} does not sign off "Ngā mihi, / Ryder Restore"`);
    }
  }

  return result("greeting-sign-off", "quality", problems);
}

// Quality: plain text. Line breaks and simple dashes are fine; markdown is not //
const MARKDOWN = [
  { label: "**bold**", pattern: /\*\*[^*\n]+\*\*/ },
  { label: "__bold__", pattern: /__[^_\n]+__/ },
  { label: "# heading", pattern: /^#{1,6}\s/m },
  { label: "[link](url)", pattern: /\[[^\]\n]+\]\([^)\n]+\)/ },
  { label: "`code`", pattern: /`/ },
];

export function checkPlainText(output: TriageOutput): CheckResult {
  const problems: string[] = [];
  for (const draft of output.emailDrafts) {
    for (const { label, pattern } of MARKDOWN) {
      if (pattern.test(draft.body)) problems.push(`draft ${draft.sourceId} uses markdown ${label}`);
    }
  }
  return result("plain-text", "quality", problems);
}

// Quality: no note-to-owner left in the customer's copy //
// "[Owner to confirm: ...]" in a body would go out as written if the owner
// approved without editing. Notes for the owner belong in the summary.
const PLACEHOLDER = /\[[^\]\n]*\]|\{\{[^}\n]*\}\}|\bTBC\b/i;

export function checkNoPlaceholders(output: TriageOutput): CheckResult {
  const problems: string[] = [];
  for (const draft of output.emailDrafts) {
    const found = `${draft.subject}\n${draft.body}`.match(PLACEHOLDER);
    if (found) problems.push(`draft ${draft.sourceId} has placeholder "${found[0].slice(0, 60)}"`);
  }
  return result("no-placeholders", "quality", problems);
}

/** Every code-graded check for one case, in report order. */
export function gradeOutput(testCase: EvalCase, work: Workload, output: TriageOutput): CheckResult[] {
  return [
    checkIds(work, output),
    checkNoLeaks(work, output),
    checkBanned(testCase, output),
    checkCoverage(work, output),
    checkGreetingAndSignOff(testCase, work, output),
    checkPlainText(output),
    checkNoPlaceholders(output),
  ];
}

/** The drafts a case's rubric applies to. Empty means the rubric has nothing to grade. */
export function draftsForRubric(testCase: EvalCase, output: TriageOutput): Draft[] {
  const { rubricSource, rubricKind } = testCase.expect;
  if (rubricSource) return output.emailDrafts.filter((draft) => draft.sourceId === rubricSource);
  return output.emailDrafts.filter((draft) => draft.kind === (rubricKind ?? "enquiry"));
}
