import { adminUserId, unauthorized } from "@/lib/agent/auth";
import { ContentRequestSchema, generateContent } from "@/lib/agent/content-model";

// POST /api/agent/content — draft social posts from a short brief //
// Admin only: every call costs API tokens.

export async function POST(request: Request) {
  if (!(await adminUserId())) return unauthorized();

  const body = ContentRequestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return Response.json({ ok: false, error: "Write a brief of at least a few words." }, { status: 400 });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ ok: false, error: "ANTHROPIC_API_KEY is not set on the server." }, { status: 503 });
  }

  try {
    const { content, usage } = await generateContent(body.data);
    return Response.json({ ok: true, content, usage });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Something went wrong.";
    return Response.json({ ok: false, error: message }, { status: 502 });
  }
}
