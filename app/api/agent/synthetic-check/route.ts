import { agentCaller, unauthorized } from "@/lib/agent/auth";
import { runSyntheticCheck } from "@/lib/agent/synthetic";
import { adminConfigured } from "@/lib/supabase/admin";

// POST /api/agent/synthetic-check — run the canary on its own //

export const maxDuration = 30;

export async function POST(request: Request) {
  const caller = await agentCaller(request);
  if (!caller) return unauthorized();

  if (!adminConfigured()) {
    return Response.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is not set on the server." },
      { status: 503 },
    );
  }

  try {
    const health = await runSyntheticCheck(caller === "cron" ? "cron" : "manual");
    // 200 even when a check failed: the request worked, and the body says what did not.
    return Response.json({ ok: true, health });
  } catch (cause) {
    console.error("[agent] synthetic check crashed:", cause);
    return Response.json(
      { ok: false, error: "The health check could not run. See the server log." },
      { status: 500 },
    );
  }
}
