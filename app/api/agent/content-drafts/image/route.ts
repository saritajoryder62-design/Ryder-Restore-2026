import { z } from "zod";
import { adminUserId, unauthorized } from "@/lib/agent/auth";
import { IMAGE_TYPES, MAX_IMAGE_BYTES, attachImage } from "@/lib/agent/content-drafts";
import { adminConfigured } from "@/lib/supabase/admin";

// POST /api/agent/content-drafts/image — attach a photo to a saved draft //
// multipart/form-data with fields "id" (the draft) and "file" (the photo).

function fail(status: number, error: string) {
  return Response.json({ ok: false, error }, { status });
}

export async function POST(request: Request) {
  if (!(await adminUserId())) return unauthorized();
  if (!adminConfigured()) return fail(503, "SUPABASE_SERVICE_ROLE_KEY is not set on the server.");

  const form = await request.formData().catch(() => null);
  const id = z.string().uuid().safeParse(form?.get("id"));
  const file = form?.get("file");

  if (!id.success) return fail(400, "Missing draft id.");
  if (!(file instanceof File)) return fail(400, "No photo attached.");
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return fail(415, "Use a JPG, PNG or WebP photo.");
  }
  if (file.size > MAX_IMAGE_BYTES) return fail(413, "That photo is over 5 MB. Try a smaller one.");

  try {
    const found = await attachImage(id.data, file);
    return found ? Response.json({ ok: true }) : fail(404, "That draft no longer exists.");
  } catch (error) {
    return fail(500, error instanceof Error ? error.message : "Something went wrong.");
  }
}
