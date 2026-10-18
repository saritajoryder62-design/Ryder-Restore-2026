import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Where the emailed sign-in link lands. Exchanging the one-time token sets the
 * session cookie, then the guest goes on to their bookings. A used or expired
 * link goes back to the sign-in form with a note, never to an error page.
 */
export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const next = request.nextUrl.searchParams.get("next") ?? "/account";

  // Only ever bounce back inside this site.
  const destination = request.nextUrl.clone();
  destination.search = "";
  destination.pathname = next.startsWith("/") && !next.startsWith("//") ? next : "/account";

  if (tokenHash) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
    if (!error) return NextResponse.redirect(destination);
    console.error("[auth] sign-in link rejected:", error.message);
  }

  const retry = request.nextUrl.clone();
  retry.pathname = "/account";
  retry.search = "?link=expired";
  return NextResponse.redirect(retry);
}
