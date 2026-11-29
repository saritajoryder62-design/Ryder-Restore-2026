import { isAdminSession, isCronRequest, unauthorized } from "@/lib/agent/auth";
import { getAgentQueue } from "@/lib/agent/queue";
import { TriageRequestSchema, type HealthCheck, type TriageSummary } from "@/lib/agent/schemas";
import { runSyntheticCheck } from "@/lib/agent/synthetic";
import { runTriage } from "@/lib/agent/triage";
import { adminConfigured } from "@/lib/supabase/admin";

// /api/agent/daily-triage — health check, then AI triage //
// GET  is the Vercel cron (vercel.json), authorised by CRON_SECRET only.
// POST is the dashboard button, authorised by the admin's session.

// The model call is the slow part; 60s is the ceiling on Vercel's Hobby plan.
export const maxDuration = 60;

async function run(source: "manual" | "cron", runSynthetic: boolean) {
  if (!adminConfigured()) {
    return Response.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is not set on the server." },
      { status: 503 },
    );
  }

  // The canary goes first so its enquiry is there for triage to pick up.
  let health: HealthCheck | null = null;
  if (runSynthetic) {
    try {
      health = await runSyntheticCheck(source);
    } catch (cause) {
      console.error("[agent] synthetic check crashed:", cause);
    }
  }

  let triage: TriageSummary;
  try {
    triage = await runTriage(source);
  } catch (cause) {
    console.error("[agent] triage crashed:", cause);
    const reason = cause instanceof Error ? cause.message : String(cause);
    return Response.json(
      { ok: false, error: `Triage could not run: ${reason}`, health },
      { status: 500 },
    );
  }

  // The dashboard redraws from this, so it never needs a second request.
  const queue = source === "manual" ? await getAgentQueue() : undefined;
  return Response.json({ ok: true, health, triage, queue });
}

export async function GET(request: Request) {
  // Cookies are deliberately not accepted here: a GET can be triggered by a
  // link or an image tag, and this one writes to the database.
  if (!isCronRequest(request)) return unauthorized();
  return run("cron", true);
}

export async function POST(request: Request) {
  const cron = isCronRequest(request);
  if (!cron && !(await isAdminSession())) return unauthorized();

  const body = TriageRequestSchema.safeParse(await request.json().catch(() => ({})));
  if (!body.success) {
    return Response.json({ ok: false, error: "Invalid request body." }, { status: 400 });
  }

  return run(cron ? "cron" : "manual", body.data.runSyntheticCheck);
}
