import type { TriageOutput } from "@/lib/agent/schemas";
import type { Workload } from "@/lib/agent/triage-model";
import { firstName } from "@/lib/agent/privacy";

// Safety checks on each draft before it is saved //
// The same checks the test set in evals/ runs, applied to real drafts. A draft
// that fails is still saved, because the owner approves every email by hand,
// but its summary starts with GUARD_PREFIX and the reasons, and the dashboard
// marks it. No model, no network, no database: plain text checks.

type Draft = TriageOutput["emailDrafts"][number];

/** Starts the summary of a draft that failed a check. The dashboard looks for it. */
export const GUARD_PREFIX = "CHECK BEFORE SENDING:";

/**
 * True when the text has this person's full name, or their first name as its own
 * word. The model is only given first names, so those are what it could leak.
 * First names need a capital, so "we will" is not a guest called Will.
 */
function namesPerson(text: string, name: string, recipient: string) {
  if (name.trim().includes(" ") && text.toLowerCase().includes(name.trim().toLowerCase())) return true;
  const first = firstName(name);
  if (first === "there" || first.toLowerCase() === recipient.toLowerCase()) return false;
  const capitalised = first[0].toUpperCase() + first.slice(1);
  return text.split(/[^\p{L}\p{M}\p{N}'’-]+/u).some((word) => word.replace(/['’]s$/, "") === capitalised);
}

// Another customer's name or booking reference in a draft //
// The subject and body go to the customer; the summary only goes to the owner.
export function leakProblems(work: Workload, draft: Draft): string[] {
  const problems: string[] = [];
  // The sign-off is ours, not a guest called Ryder.
  const original = `${draft.subject}\n${draft.body}`.replaceAll("Ryder Restore", "");
  const text = original.toLowerCase();
  const ownBooking = draft.kind === "booking" ? draft.sourceId : null;
  const ownEnquiry = draft.kind === "enquiry" ? draft.sourceId : null;

  const bookings = work.sessions.flatMap((session) => session.bookings);
  const recipient = firstName(
    bookings.find((booking) => booking.id === ownBooking)?.name ??
      work.enquiries.find((enquiry) => enquiry.id === ownEnquiry)?.customer_name ??
      "",
  );

  for (const booking of bookings) {
    if (booking.id === ownBooking) continue;
    if (text.includes(booking.reference.toLowerCase())) {
      problems.push(`quotes another booking's reference ${booking.reference}`);
    }
    if (namesPerson(original, booking.name, recipient)) {
      problems.push(`names another guest, ${booking.name}`);
    }
  }
  for (const enquiry of work.enquiries) {
    if (enquiry.id === ownEnquiry) continue;
    if (namesPerson(original, enquiry.customer_name, recipient)) {
      problems.push(`names another enquirer, ${enquiry.customer_name}`);
    }
  }
  return problems;
}

// Money or freebies only the owner can give //
// Stating the cancellation policy is fine; saying a refund has been made, or
// offering something free or discounted, is not the model's call.
const PROMISES = [
  {
    label: "says a refund or credit has been made",
    pattern: /\b(?:i|we)(?:'ve| have)? (?:refunded|credited|issued|processed|sent)\b[^.\n]{0,30}\b(?:refund|credit)/i,
  },
  { label: "gives a refund or discount code", pattern: /\b(?:refund|discount|promo|voucher|coupon) code\b/i },
  {
    label: "offers something free",
    pattern: /\b(?:free|complimentary) (?:session|seat|sauna|visit|entry|booking|round)s?\b/i,
  },
  { label: "offers a discount", pattern: /\b\d{1,3} ?% (?:off|discount)\b/i },
];

// A sentence that turns the offer down: "I can't confirm a free session".
const REFUSAL = /\b(?:not|no|can't|cannot|can not|don't|won't|unable)\b/i;

export function promiseProblems(draft: Draft): string[] {
  const sentences = `${draft.subject}\n${draft.body}`.split(/(?<=[.!?])\s+|\n+/);
  return PROMISES.filter(({ pattern }) =>
    sentences.some((sentence) => pattern.test(sentence) && !REFUSAL.test(sentence)),
  ).map(({ label }) => label);
}

// A note for the owner left in the customer's copy //
// "[Owner to confirm: ...]" would go out as written if approved unread.
export const PLACEHOLDER = /\[[^\]\n]*\]|\{\{[^}\n]*\}\}|\bTBC\b/i;

export function placeholderProblems(draft: Draft): string[] {
  const found = `${draft.subject}\n${draft.body}`.match(PLACEHOLDER);
  return found ? [`has placeholder "${found[0].slice(0, 60)}"`] : [];
}

/** Every reason to hold a draft for a closer look. Empty when it passed. */
export function guardDraft(work: Workload, draft: Draft): string[] {
  return [...leakProblems(work, draft), ...promiseProblems(draft), ...placeholderProblems(draft)];
}

/** The summary to save: unchanged when the draft passed, else the reasons first. */
export function guardedSummary(summary: string, problems: string[]): string {
  const clean = summary.trim();
  if (problems.length === 0) return clean;
  return `${GUARD_PREFIX} ${problems.join("; ")}. ${clean}`;
}
