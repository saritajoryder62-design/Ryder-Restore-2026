import { adminUserId, unauthorized } from "@/lib/agent/auth";
import {
  SaveDraftSchema,
  UpdateDraftSchema,
  listDrafts,
  saveDraft,
  setDraftStatus,
} from "@/lib/agent/content-drafts";
import { adminConfigured } from "@/lib/supabase/admin";

// /api/agent/content-drafts — list, save, and mark content drafts posted //

function fail(status: number, error: string) {
  return Response.json({ ok: false, error }, { status });
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export async function GET() {
  if (!(await adminUserId())) return unauthorized();
  if (!adminConfigured()) return fail(503, "SUPABASE_SERVICE_ROLE_KEY is not set on the server.");
  try {
    return Response.json({ ok: true, drafts: await listDrafts() });
  } catch (error) {
    return fail(500, message(error));
  }
}

export async function POST(request: Request) {
  const userId = await adminUserId();
  if (!userId) return unauthorized();
  if (!adminConfigured()) return fail(503, "SUPABASE_SERVICE_ROLE_KEY is not set on the server.");

  const body = SaveDraftSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "Invalid draft.");
  try {
    return Response.json({ ok: true, id: await saveDraft(body.data, userId) });
  } catch (error) {
    return fail(500, message(error));
  }
}

export async function PATCH(request: Request) {
  if (!(await adminUserId())) return unauthorized();
  if (!adminConfigured()) return fail(503, "SUPABASE_SERVICE_ROLE_KEY is not set on the server.");

  const body = UpdateDraftSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "Invalid request body.");
  try {
    const found = await setDraftStatus(body.data.id, body.data.status);
    return found ? Response.json({ ok: true }) : fail(404, "That draft no longer exists.");
  } catch (error) {
    return fail(500, message(error));
  }
}
