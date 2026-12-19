import { isStatsRequest, unauthorized } from "@/lib/agent/auth";
import { getStats } from "@/lib/agent/stats";
import { adminConfigured } from "@/lib/supabase/admin";

// GET /api/stats — page views per day and triage runs, last 30 days //
// Read only, for the owner's own dashboard. Authorised by STATS_KEY, which opens
// nothing else. Holds totals and costs, never anything about a customer.

export async function GET(request: Request) {
  if (!isStatsRequest(request)) return unauthorized();

  if (!adminConfigured()) {
    return Response.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is not set on the server." },
      { status: 503 },
    );
  }

  const stats = await getStats();
  if (!stats) {
    return Response.json({ ok: false, error: "The stats could not be read." }, { status: 500 });
  }

  return Response.json({ ok: true, ...stats }, { headers: { "Cache-Control": "no-store" } });
}
