import "server-only";
import { timingSafeEqual } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/supabase/env";

// Who may call the /api/agent routes //
// The routes use the service role key, which skips RLS, so this check is the
// only thing standing between the internet and the bookings table.

export type AgentCaller = "cron" | "admin";

// True when the request carries "Authorization: Bearer <secret>" //
// An unset secret lets nobody in.
function hasBearer(request: Request, secret: string | undefined) {
  if (!secret) return false;

  const sent = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return sent.length === expected.length && timingSafeEqual(sent, expected);
}

// Vercel Cron sends CRON_SECRET on every invocation //
export function isCronRequest(request: Request) {
  return hasBearer(request, process.env.CRON_SECRET);
}

// The owner's own dashboard sends STATS_KEY. It opens /api/stats and nothing else //
export function isStatsRequest(request: Request) {
  return hasBearer(request, process.env.STATS_KEY);
}

// Same test as requireAdmin() in app/actions.ts: signed in and on the admins list //
// Returns the admin's user id, for the audit trail, or null for anyone else.
export async function adminUserId(): Promise<string | null> {
  if (!supabaseConfigured()) return null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: isAdmin } = await supabase.rpc("is_admin");
  return isAdmin === true ? user.id : null;
}

export async function isAdminSession() {
  return (await adminUserId()) !== null;
}

export async function agentCaller(request: Request): Promise<AgentCaller | null> {
  if (isCronRequest(request)) return "cron";
  if (await isAdminSession()) return "admin";
  return null;
}

export function unauthorized() {
  return Response.json({ ok: false, error: "Not authorised." }, { status: 401 });
}
