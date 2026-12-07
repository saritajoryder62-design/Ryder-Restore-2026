import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCases, toWorkload } from "@/evals/cases";
import type { TriageOutput } from "@/lib/agent/schemas";
import { buildUserMessage, idLabels, withDatabaseIds } from "@/lib/agent/triage-model";

// The model sees S1 / B1 / E1, never a UUID; replies are mapped back before saving. //

const [mixed] = loadCases(path.join("evals", "cases"), "integrity-mixed-workload");
const work = toWorkload(mixed);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

describe("idLabels", () => {
  it("gives every session, booking and enquiry its own label", () => {
    const { toLabel, fromLabel } = idLabels(work);
    const bookings = work.sessions.flatMap((session) => session.bookings);
    expect(toLabel.size).toBe(work.sessions.length + bookings.length + work.enquiries.length);
    expect(fromLabel.size).toBe(toLabel.size);
    expect(toLabel.get(work.sessions[0].row.id)).toBe("S1");
    expect(toLabel.get(bookings[0].id)).toBe("B1");
    expect(toLabel.get(work.enquiries[0].id)).toBe("E1");
  });

  it("is the same for the same workload", () => {
    expect([...idLabels(work).toLabel]).toEqual([...idLabels(toWorkload(mixed)).toLabel]);
  });
});

describe("buildUserMessage", () => {
  it("shows the model labels, not database ids", () => {
    const message = buildUserMessage(work, mixed.today);
    expect(message).not.toMatch(UUID);
    for (const session of work.sessions) expect(message).not.toContain(`"${session.row.id}"`);
    expect(message).toContain('"E1"');
  });
});

describe("withDatabaseIds", () => {
  const { toLabel, fromLabel } = idLabels(work);
  const session = work.sessions[0];
  const booking = work.bookingsToDraft[0];
  const enquiry = work.enquiries[0];

  const reply: TriageOutput = {
    prepTasks: [
      { sessionId: toLabel.get(session.row.id)!, bookingId: null, title: "Wood", notes: "", priority: "high" },
      {
        sessionId: ` ${toLabel.get(session.row.id)!} `,
        bookingId: toLabel.get(session.bookings[0].id)!,
        title: "Guest note",
        notes: "",
        priority: "normal",
      },
    ],
    emailDrafts: [
      { kind: "booking", sourceId: toLabel.get(booking.id)!, subject: "s", body: "b", summary: "" },
      { kind: "enquiry", sourceId: toLabel.get(enquiry.id)!, subject: "s", body: "b", summary: "" },
      { kind: "enquiry", sourceId: "E99", subject: "s", body: "b", summary: "" },
    ],
  };

  it("maps labels back to database ids, ignoring stray spaces", () => {
    const mapped = withDatabaseIds(reply, { toLabel, fromLabel });
    expect(mapped.prepTasks.map((task) => task.sessionId)).toEqual([session.row.id, session.row.id]);
    expect(mapped.prepTasks.map((task) => task.bookingId)).toEqual([null, session.bookings[0].id]);
    expect(mapped.emailDrafts[0].sourceId).toBe(booking.id);
    expect(mapped.emailDrafts[1].sourceId).toBe(enquiry.id);
  });

  it("passes an unknown label through, so save() drops it", () => {
    expect(withDatabaseIds(reply, { toLabel, fromLabel }).emailDrafts[2].sourceId).toBe("E99");
  });
});
