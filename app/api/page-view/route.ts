import { PageViewSchema } from "@/lib/agent/schemas";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";

// POST /api/page-view — count one view of a public page //
// Called by <PageViewBeacon>. Public on purpose, so it accepts as little as it
// can: a path from a fixed list, and nothing about who is looking.

const BOT = /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse|pingdom|uptime/i;

// Always "no content": a visitor's browser has nothing to do with the result,
// and an error here must never show up on their page.
const done = () => new Response(null, { status: 204 });

export async function POST(request: Request) {
  if (!adminConfigured()) return done();
  if (BOT.test(request.headers.get("user-agent") ?? "")) return done();

  const body = PageViewSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return done();

  const { error } = await createAdminClient().from("page_views").insert({ path: body.data.path });
  if (error) console.warn("[page-view] not recorded:", error.message);

  return done();
}
