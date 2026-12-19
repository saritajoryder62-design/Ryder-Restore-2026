import { beforeEach, describe, expect, it, vi } from "vitest";

type Reply = { data: unknown; error: { message: string } | null };
const state = vi.hoisted(() => ({
  headers: new Headers(),
  bookings: 1,
  isAdmin: false,
  limited: new Set<string>(),
  limitError: false,
  replies: {} as Record<string, unknown>,
  adminCalls: [] as { fn: string; args: Record<string, unknown> }[],
  publicCalls: [] as string[],
}));
const sendMail = vi.hoisted(() => vi.fn(async () => ({ ok: true })));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => state.headers }));
vi.mock("@/lib/email/mailer", () => ({ sendMail, mailerConfigured: () => true, ownerEmail: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.isAdmin ? { id: "u1" } : null } }) },
    rpc: async (fn: string): Promise<Reply> => {
      state.publicCalls.push(fn);
      return { data: fn === "is_admin" ? state.isAdmin : null, error: null };
    },
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        single: async () => ({ data: { ...ROW, status: "confirmed" }, error: null }),
      };
      return query;
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  adminConfigured: () => true,
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>): Promise<Reply> => {
      state.adminCalls.push({ fn, args });
      if (fn !== "take_rate_limit") return { data: state.replies[fn] ?? null, error: null };
      if (state.limitError) return { data: null, error: { message: "down" } };
      return { data: !state.limited.has(String(args.p_key)), error: null };
    },
    from: () => ({ select: () => ({ eq: async () => ({ count: state.bookings, error: null }) }) }),
    auth: {
      admin: {
        createUser: async () => ({}),
        generateLink: async () => ({ data: { properties: { hashed_token: "token" } }, error: null }),
      },
    },
  }),
}));

import { cancelBooking, cancelBookingAsAdmin, findBooking, requestSignInLink } from "@/app/actions";

const ROW = {
  id: "b1", session_id: "s1", name: "Test Guest", email: "guest@example.com", phone: "0211234567",
  seats: 1, status: "confirmed", reference: "RR-12345",
};
const EMPTY_ROW = Object.fromEntries(Object.keys(ROW).map((key) => [key, null]));
const limits = () =>
  state.adminCalls.filter((call) => call.fn === "take_rate_limit").map((call) => call.args.p_key);

beforeEach(() => {
  Object.assign(state, {
    headers: new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }),
    bookings: 1, isAdmin: false, limited: new Set(), limitError: false, replies: {}, adminCalls: [], publicCalls: [],
  });
  sendMail.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("requestSignInLink", () => {
  it("counts the IP and the tidied email, then sends the link", async () => {
    expect((await requestSignInLink(" Guest@Example.com ")).ok).toBe(true);
    expect(limits()).toEqual(["signin:ip:203.0.113.9", "signin:email:guest@example.com"]);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("gives the same reply, but sends nothing, when either limit is reached", async () => {
    const normal = await requestSignInLink("guest@example.com");
    sendMail.mockClear();
    for (const key of ["signin:ip:203.0.113.9", "signin:email:guest@example.com"]) {
      state.limited = new Set([key]);
      expect(await requestSignInLink("guest@example.com")).toEqual(normal);
    }
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("counts an email with no booking, and gives the same reply", async () => {
    const normal = await requestSignInLink("guest@example.com");
    state.bookings = 0;
    state.adminCalls = [];
    expect(await requestSignInLink("stranger@example.com")).toEqual(normal);
    expect(limits()).toContain("signin:email:stranger@example.com");
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when the count cannot be made", async () => {
    state.limitError = true;
    expect((await requestSignInLink("guest@example.com")).ok).toBe(false);
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("guest booking lookups", () => {
  it("reads the empty row as no match", async () => {
    state.replies = { find_booking: EMPTY_ROW, cancel_booking: EMPTY_ROW };
    const error = "No booking matches that reference and email.";
    expect(await findBooking("RR-00000", "guest@example.com")).toEqual({ ok: false, error });
    expect(await cancelBooking("RR-00000", "guest@example.com")).toEqual({ ok: false, error });
  });

  it("finds an old reference, using the server key only", async () => {
    state.replies = { find_booking: ROW };
    expect(await findBooking("rr-12345", "guest@example.com")).toMatchObject({ ok: true, data: { reference: "RR-12345" } });
    expect(state.publicCalls).toEqual([]);
  });

  it("stops before the lookup when the IP is over its limit", async () => {
    state.limited = new Set(["manage:ip:203.0.113.9"]);
    const result = await findBooking("RR-12345", "guest@example.com");
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("Too many tries") });
    expect(state.adminCalls.map((call) => call.fn)).toEqual(["take_rate_limit"]);
  });
});

describe("cancelBookingAsAdmin", () => {
  it("refuses someone who is not an admin before using the server key", async () => {
    expect((await cancelBookingAsAdmin("b1", { refund: false, notify: false })).ok).toBe(false);
    expect(state.adminCalls).toEqual([]);
  });

  it("clears the guest's failed tries, then cancels", async () => {
    state.isAdmin = true;
    expect((await cancelBookingAsAdmin("b1", { refund: false, notify: false })).ok).toBe(true);
    expect(state.adminCalls.map((call) => call.fn)).toEqual(["clear_booking_tries", "cancel_booking"]);
  });
});
