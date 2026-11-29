import { adminUserId, unauthorized } from "@/lib/agent/auth";
import { UpdateStatusSchema } from "@/lib/agent/schemas";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";

// PATCH /api/agent/update-status — tick off a prep task, or dismiss a draft //

function fail(status: number, error: string) {
  return Response.json({ ok: false, error }, { status });
}

export async function PATCH(request: Request) {
  const userId = await adminUserId();
  if (!userId) return unauthorized();

  const body = UpdateStatusSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "Invalid request body.");

  if (!adminConfigured()) return fail(503, "SUPABASE_SERVICE_ROLE_KEY is not set on the server.");
  const admin = createAdminClient();

  if (body.data.kind === "prep_task") {
    const { data, error } = await admin
      .from("prep_tasks")
      .update({ status: body.data.status })
      .eq("id", body.data.id)
      .select("id")
      .maybeSingle();

    if (error) return fail(500, "Could not update that task.");
    if (!data) return fail(404, "That task no longer exists.");
    return Response.json({ ok: true });
  }

  // Only a pending draft can be dismissed: a sent one stays sent.
  const { data, error } = await admin
    .from("email_drafts")
    .update({ status: "dismissed", dismissed_by: userId, dismissed_at: new Date().toISOString() })
    .eq("id", body.data.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (error) return fail(500, "Could not dismiss that draft.");
  if (!data) return fail(409, "That draft has already been sent or dismissed.");
  return Response.json({ ok: true });
}
