import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadCases, toWorkload } from "@/evals/cases";
import type { TriageOutput } from "@/lib/agent/schemas";
import {
  buildUserMessage,
  callModel,
  idLabels,
  modelsUsed,
  newUsage,
  unknownLabels,
  withDatabaseIds,
} from "@/lib/agent/triage-model";

// Stand-in for the API: each test queues the replies messages.parse() returns.
const parse = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { parse };
  },
}));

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

  it("leaves out surnames, emails, phone numbers and booking references", () => {
    const [first, ...rest] = work.enquiries;
    const message = buildUserMessage(
      { ...work, enquiries: [{ ...first, message: "Ring 021 555 0199 or me@example.com about RR-12345" }, ...rest] },
      mixed.today,
    );
    for (const { name, email, phone, reference } of work.sessions.flatMap((session) => session.bookings)) {
      expect(message).not.toContain(name);
      expect(message).not.toContain(email);
      expect(message).not.toContain(phone);
      expect(message).not.toContain(reference);
    }
    for (const enquiry of work.enquiries) {
      expect(message).not.toContain(enquiry.customer_name);
      expect(message).not.toContain(enquiry.customer_email);
    }
    expect(message).not.toMatch(/021 555 0199|me@example\.com|RR-12345/);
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

describe("unknownLabels", () => {
  it("lists labels the model was not given, and nothing else", () => {
    const { toLabel, fromLabel } = idLabels(work);
    const reply: TriageOutput = {
      prepTasks: [
        { sessionId: toLabel.get(work.sessions[0].row.id)!, bookingId: "B99", title: "t", notes: "", priority: "normal" },
      ],
      emailDrafts: [{ kind: "enquiry", sourceId: " E1 ", subject: "s", body: "b", summary: "" }],
    };
    expect(unknownLabels(reply, { toLabel, fromLabel })).toEqual(["B99"]);
  });
});

describe("callModel escalation", () => {
  const { toLabel } = idLabels(work);
  const good: TriageOutput = {
    prepTasks: [],
    emailDrafts: [{ kind: "enquiry", sourceId: toLabel.get(work.enquiries[0].id)!, subject: "s", body: "b", summary: "" }],
  };
  const madeUpId: TriageOutput = {
    prepTasks: [],
    emailDrafts: [{ kind: "enquiry", sourceId: "E99", subject: "s", body: "b", summary: "" }],
  };
  const reply = (output: TriageOutput | null, stop_reason = "end_turn") => ({
    parsed_output: output,
    stop_reason,
    usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 900, cache_creation_input_tokens: 0 },
  });
  const options = { model: "small", escalateTo: "large", today: mixed.today };

  beforeEach(() => parse.mockReset());

  it("makes one call when the first reply is usable", async () => {
    parse.mockResolvedValueOnce(reply(good));
    const usage = newUsage();
    const output = await callModel(work, usage, options);
    expect(output.emailDrafts[0].sourceId).toBe(work.enquiries[0].id);
    expect(parse).toHaveBeenCalledTimes(1);
    expect(modelsUsed(usage, "-")).toBe("small");
    expect(usage.calls[0].cacheReadTokens).toBe(900);
  });

  it("caches the system prompt", async () => {
    parse.mockResolvedValueOnce(reply(good));
    await callModel(work, newUsage(), options);
    expect(parse.mock.calls[0][0].system[0].cache_control).toEqual({ type: "ephemeral" });
  });

  it.each([
    ["a refusal", reply(null, "refusal")],
    ["a cut-off reply", reply(null, "max_tokens")],
    ["a reply that does not match the schema", reply({ prepTasks: "no" } as unknown as TriageOutput)],
    ["a made-up id", reply(madeUpId)],
  ])("retries %s once on the larger model", async (_, first) => {
    parse.mockResolvedValueOnce(first).mockResolvedValueOnce(reply(good));
    const usage = newUsage();
    await callModel(work, usage, options);
    expect(parse.mock.calls.map((call) => call[0].model)).toEqual(["small", "large"]);
    expect(modelsUsed(usage, "-")).toBe("small > large");
    expect(usage.calls).toHaveLength(2);
  });

  it("keeps the last try's reply when it has a made-up id, for save() to filter", async () => {
    parse.mockResolvedValueOnce(reply(madeUpId)).mockResolvedValueOnce(reply(madeUpId));
    const output = await callModel(work, newUsage(), options);
    expect(output.emailDrafts[0].sourceId).toBe("E99");
  });

  it("fails when the larger model's reply is not usable either", async () => {
    parse.mockResolvedValue(reply(null, "refusal"));
    await expect(callModel(work, newUsage(), options)).rejects.toThrow("declined");
    expect(parse).toHaveBeenCalledTimes(2);
  });

  it("does not retry an API error, which would fail on any model", async () => {
    parse.mockRejectedValueOnce(new Error("401 invalid x-api-key"));
    await expect(callModel(work, newUsage(), options)).rejects.toThrow("401");
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it("does not retry when escalation is off", async () => {
    parse.mockResolvedValueOnce(reply(null, "refusal"));
    await expect(callModel(work, newUsage(), { ...options, escalateTo: null })).rejects.toThrow("declined");
    expect(parse).toHaveBeenCalledTimes(1);
  });
});
