import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

// Runs the real SQL files against an in-memory Postgres. Never touches Supabase.

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
const BEFORE_DEPLOY = [
  "migrations/security_1_rate_limits_table.sql",
  "migrations/security_2_rate_limit_functions.sql",
  "migrations/security_3_holds_and_references.sql",
];
const AFTER_DEPLOY = "migrations/security_4_limit_booking_lookups.sql";
const LONG_REFERENCE = /^RR-[0-9A-HJKMNP-TV-Z]{10}$/;
const OLD = "RR-12345";
const NEW = "RR-7K2M9QX4TD";
const EMAIL = "guest@example.com";

let db: PGlite;

/** One statement in its own transaction, as that role, like a PostgREST call. */
async function as<T = Record<string, unknown>>(role: string, sql: string, params: unknown[] = []) {
  await db.exec(`set role ${role}`);
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.exec("reset role");
  }
}

const find = async (reference: string, email = EMAIL, role = "service_role") =>
  (await as<{ id: string | null; reference: string | null }>(
    role,
    "select * from public.find_booking($1, $2)",
    [reference, email],
  ))[0];

const hold = async (minutes: number, role = "anon") =>
  (await as<{ reference: string; minutes: number }>(
    role,
    `select reference, extract(epoch from expires_at - now())::float / 60 as minutes
     from public.hold_seats('s1', 'Test Guest', 'hold@example.com', '0211234567', 1, $1)`,
    [minutes],
  ))[0];

async function guessWrong(times: number, email = EMAIL) {
  for (let i = 0; i < times; i++) await find("RR-00000", email);
}

beforeAll(async () => {
  db = new PGlite();
  // What Supabase provides before any of our SQL runs.
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select (auth.jwt() ->> 'sub')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role;
  `);
  // PGlite has no pgcrypto by default, and nothing here needs it.
  await db.exec(read("schema.sql").replace("create extension if not exists pgcrypto;", ""));
  for (const file of ["manage.sql", "payments.sql", "admins.sql", "migrations/booking_cutoff.sql"]) {
    await db.exec(read(file));
  }
  await db.exec(`
    insert into public.locations (id, name, region, meet_point, blurb, image)
      values ('l1', 'Lake', 'Region', 'Jetty', 'Blurb', 'x.jpg');
    insert into public.sessions (id, location_id, date, start_time, capacity) values
      ('s1', 'l1', current_date + 7, '18:00', 20), ('s2', 'l1', current_date + 8, '18:00', 20);
    insert into public.bookings (session_id, name, email, phone, seats, reference, status, expires_at)
      values ('s1', 'Squatter', 'squat@example.com', '0211234567', 1, 'RR-99999', 'pending', now() + interval '5 years');
  `);
  // Twice, to prove that the files are safe to re-run.
  for (const file of [...BEFORE_DEPLOY, ...BEFORE_DEPLOY]) await db.exec(read(file));
}, 60_000);

describe("after the three files that run before deploy", () => {
  it("keeps the live site's lookups working with the public key", async () => {
    await expect(find("RR-00000", EMAIL, "anon")).rejects.toThrow("BOOKING_NOT_FOUND");
  });

  it("cuts short a hold that was made with an overlong time", async () => {
    const { rows } = await db.query(
      "select expires_at = created_at + interval '30 minutes' as fixed from public.bookings where reference = 'RR-99999'",
    );
    expect(rows).toEqual([{ fixed: true }]);
  });
});

describe("after all four files", () => {
  beforeAll(async () => {
    await db.exec(read(AFTER_DEPLOY));
    await db.exec(read(AFTER_DEPLOY));
  });

  beforeEach(async () => {
    await db.exec("delete from public.rate_limits; delete from public.bookings;");
    for (const reference of [OLD, NEW]) {
      await db.query(
        `insert into public.bookings (session_id, name, email, phone, seats, reference)
         values ('s1', 'Test Guest', $1, '0211234567', 1, $2)`,
        [EMAIL, reference],
      );
    }
  });

  it("holds seats for 30 minutes whatever the caller asks for", async () => {
    for (const minutes of [5_000_000, 1, -10]) {
      expect((await hold(minutes)).minutes).toBeCloseTo(30, 3);
    }
  });

  it("makes long references for holds and for manual bookings", async () => {
    const held = [];
    for (let i = 0; i < 10; i++) held.push((await hold(30)).reference);
    const [manual] = await as<{ reference: string }>(
      "service_role",
      "select reference from public.book_seats('s1', 'Walk In', 'walk@example.com', '0211234567', 1)",
    );
    const all = [...held, manual.reference];
    for (const reference of all) expect(reference).toMatch(LONG_REFERENCE);
    expect(new Set(all).size).toBe(all.length);
  });

  it("refuses every locked function to the public and signed-in keys", async () => {
    const calls = [
      `select * from public.find_booking('${OLD}', '${EMAIL}')`,
      `select * from public.cancel_booking('${OLD}', '${EMAIL}')`,
      `select * from public.reschedule_booking('${OLD}', '${EMAIL}', 's2')`,
      "select public.take_rate_limit('x', 1, 60)",
      "select public.give_back_rate_limit('x')",
      `select public.clear_booking_tries('${EMAIL}')`,
      "select public.new_booking_reference()",
      "select * from public.book_seats('s1', 'Test', 'a@example.com', '0211234567', 1)",
      "select * from public.rate_limits",
    ];
    for (const role of ["anon", "authenticated"]) {
      for (const call of calls) await expect(as(role, call), call).rejects.toThrow("permission denied");
    }
  });

  it("finds old and new references, in any letter case", async () => {
    expect((await find(OLD)).reference).toBe(OLD);
    expect((await find(` ${NEW.toLowerCase()} `, EMAIL.toUpperCase())).reference).toBe(NEW);
  });

  it("keeps count of wrong tries and then blocks the email", async () => {
    for (let i = 0; i < 10; i++) expect((await find("RR-00000")).id).toBeNull();
    await expect(find("RR-00000")).rejects.toThrow("TOO_MANY_TRIES");
    // The error rolls back, so check that it stays blocked, and that a right
    // guess looks exactly like a wrong one.
    await expect(find("RR-00000", ` ${EMAIL.toUpperCase()}`)).rejects.toThrow("TOO_MANY_TRIES");
    await expect(find(OLD)).rejects.toThrow("TOO_MANY_TRIES");
    expect((await find("RR-00000", "someone-else@example.com")).id).toBeNull();
  });

  it("lets a new long reference through a block without lifting it", async () => {
    await guessWrong(10);
    expect((await find(NEW)).reference).toBe(NEW);
    await expect(find(OLD)).rejects.toThrow("TOO_MANY_TRIES");
  });

  it("does not count right answers", async () => {
    for (let i = 0; i < 25; i++) await find(OLD);
    await guessWrong(9);
    expect((await find(OLD)).reference).toBe(OLD);
  });

  it("counts wrong tries made through cancel and reschedule", async () => {
    for (let i = 0; i < 5; i++) {
      const [cancelled] = await as<{ id: null }>("service_role", `select * from public.cancel_booking('RR-00000', '${EMAIL}')`);
      const [moved] = await as<{ id: null }>("service_role", `select * from public.reschedule_booking('RR-00000', '${EMAIL}', 's2')`);
      expect([cancelled.id, moved.id]).toEqual([null, null]);
    }
    await expect(as("service_role", `select * from public.cancel_booking('${OLD}', '${EMAIL}')`)).rejects.toThrow("TOO_MANY_TRIES");
  });

  it("still moves and cancels with the right details", async () => {
    const [moved] = await as("service_role", `select session_id, reference from public.reschedule_booking('${OLD}', '${EMAIL}', 's2')`);
    expect(moved).toEqual({ session_id: "s2", reference: OLD });
    const [cancelled] = await as("service_role", `select status from public.cancel_booking('${OLD}', '${EMAIL}')`);
    expect(cancelled).toEqual({ status: "cancelled" });
  });

  it("unblocks after an hour, or when the admin clears it", async () => {
    await guessWrong(10);
    await db.exec("update public.rate_limits set window_start = now() - interval '61 minutes'");
    expect((await find(OLD)).reference).toBe(OLD);

    await guessWrong(10);
    await expect(find(OLD)).rejects.toThrow("TOO_MANY_TRIES");
    await as("service_role", "select public.clear_booking_tries($1)", [EMAIL]);
    expect((await find(OLD)).reference).toBe(OLD);
  });

  it("stores no readable email or IP address, and deletes old rows", async () => {
    await guessWrong(1);
    const { rows } = await db.query<{ key: string }>("select key from public.rate_limits");
    expect(rows[0].key).toMatch(/^[0-9a-f]{64}$/);
    await db.exec("update public.rate_limits set window_start = now() - interval '2 days'");
    await find("RR-00000", "other@example.com");
    const left = await db.query("select 1 from public.rate_limits");
    expect(left.rows).toHaveLength(1);
  });

  it("shows a signed-in guest their own bookings only once clients.sql has run", async () => {
    await db.exec(`insert into public.bookings (session_id, name, email, phone, seats, reference)
      values ('s1', 'Other Guest', 'other@example.com', '0211234567', 1, 'RR-54321')`);
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: "00000000-0000-0000-0000-000000000001", email: EMAIL }),
    ]);
    const mine = () => as<{ email: string }>("authenticated", "select email from public.bookings");

    expect(await mine()).toEqual([]);
    await db.exec(read("clients.sql"));
    expect(await mine()).toEqual([{ email: EMAIL }, { email: EMAIL }]);
    await db.exec("reset request.jwt.claims");
  });
});
