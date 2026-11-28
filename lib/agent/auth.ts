import "server-only";
import { timingSafeEqual } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/supabase/env";

// Who may call the /api/agent routes //
// The routes use the service role key, which skips RLS, so this check is the
// only thing standing between the internet and the bookings table.

export type AgentCaller = "cron" | "admin";

// Vercel Cron sends "Authorization: Bearer <CRON_SECRET>" on every invocation //
export function isCronRequest(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const sent = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return sent.length === expected.length && timingSafeEqual(sent, expected);
}

// Same test as requireAdmin() in app/actions.ts: signed in and on the admins list //
export async function isAdminSession() {
  if (!supabaseConfigured()) return false;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;

  const { data: isAdmin } = await supabase.rpc("is_admin");
  return isAdmin === true;
}

export async function agentCaller(request: Request): Promise<AgentCaller | null> {
  if (isCronRequest(request)) return "cron";
  if (await isAdminSession()) return "admin";
  return null;
}

export function unauthorized() {
  return Response.json({ ok: false, error: "Not authorised." }, { status: 401 });
}
