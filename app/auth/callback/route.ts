import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Where Google sends the guest back after consent. Exchanging the one-time code
 * sets the session cookie, then the guest goes on to their bookings. A refused
 * or failed sign-in returns to the form with a note, never to an error page.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const next = request.nextUrl.searchParams.get("next") ?? "/account";

  // Only ever bounce back inside this site.
  const destination = request.nextUrl.clone();
  destination.search = "";
  destination.pathname = next.startsWith("/") && !next.startsWith("//") ? next : "/account";

  const providerError = request.nextUrl.searchParams.get("error_description");
  if (providerError) console.error("[auth] google sign-in failed upstream:", providerError);

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(destination);
    console.error("[auth] google sign-in rejected:", error.message);
  }

  const retry = request.nextUrl.clone();
  retry.pathname = "/account";
  retry.search = "?link=google";
  return NextResponse.redirect(retry);
}
