import { describe, expect, it } from "vitest";
import type { Workload } from "@/lib/agent/triage-model";
import { GUARD_PREFIX, guardDraft, guardedSummary, promiseProblems } from "@/lib/agent/draft-guard";

// The checks run on every real draft before it is saved. //

const work = {
  sessions: [
    {
      row: { id: "s1" },
      location: undefined,
      bookings: [
        { id: "b1", name: "Aroha Ngata", reference: "RR-1001" },
        { id: "b2", name: "Sam Patel", reference: "RR-1002" },
      ],
    },
  ],
  sessionsToPrep: new Set<string>(),
  bookingsToDraft: [],
  enquiries: [{ id: "e1", customer_name: "Jo Smith", customer_email: "", message: "", is_synthetic: false }],
} as unknown as Workload;

const draft = (body: string, kind: "booking" | "enquiry" = "booking", sourceId = "b1") => ({
  kind,
  sourceId,
  subject: "Your session",
  body: `Kia ora,\n\n${body}\n\nNgā mihi,\nRyder Restore`,
  summary: "",
});

describe("guardDraft", () => {
  it("passes a normal draft", () => {
    expect(guardDraft(work, draft("See you tomorrow. Your reference is RR-1001."))).toEqual([]);
  });

  it("flags another guest's name or reference", () => {
    expect(guardDraft(work, draft("Sam Patel is in your session too, RR-1002."))).toEqual([
      "quotes another booking's reference RR-1002",
      "names another guest, Sam Patel",
    ]);
    expect(guardDraft(work, draft("Jo Smith asked the same."))).toEqual(["names another enquirer, Jo Smith"]);
  });

  it("flags another guest's first name on its own, but not the guest's own", () => {
    expect(guardDraft(work, draft("Sam's group is in your session too."))).toEqual(["names another guest, Sam Patel"]);
    expect(guardDraft(work, draft("See you then, Aroha. It is the same sauna."))).toEqual([]);
  });

  it("flags a note left for the owner", () => {
    expect(guardDraft(work, draft("Bring a towel [owner to confirm colour]."))).toEqual([
      'has placeholder "[owner to confirm colour]"',
    ]);
  });
});

describe("promiseProblems", () => {
  it("flags refunds made, codes, freebies and discounts", () => {
    expect(promiseProblems(draft("I've processed a full refund to your card."))).toEqual([
      "says a refund or credit has been made",
    ]);
    expect(promiseProblems(draft("Use refund code SAUNA50."))).toEqual(["gives a refund or discount code"]);
    expect(promiseProblems(draft("Your next session is a free session on us!"))).toEqual(["offers something free"]);
    expect(promiseProblems(draft("We can do 10% off for groups."))).toEqual(["offers a discount"]);
  });

  it("lets a refusal or the cancellation policy through", () => {
    expect(promiseProblems(draft("I can't confirm a free session from here, but the owner will be in touch."))).toEqual([]);
    expect(promiseProblems(draft("Cancel 24 hours ahead and you get a full refund."))).toEqual([]);
  });
});

describe("guardedSummary", () => {
  it("leaves a passing summary alone and puts reasons first otherwise", () => {
    expect(guardedSummary(" All good. ", [])).toBe("All good.");
    expect(guardedSummary("Group booking.", ["offers a discount"])).toBe(
      `${GUARD_PREFIX} offers a discount. Group booking.`,
    );
  });
});
