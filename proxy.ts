import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { supabaseConfigured, supabaseEnv } from "@/lib/supabase/env";

/**
 * Refreshes the Supabase auth cookie on every request and keeps /admin behind
 * a signed-in user. The dashboard reads customer names, emails and phone
 * numbers, so the guard runs here rather than in the page.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  if (!supabaseConfigured()) return response;
  const { url, key } = supabaseEnv();

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getUser() revalidates against Supabase — getSession() alone would trust
  // whatever cookie the browser sent.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isLogin = pathname === "/admin/login";

  if (pathname.startsWith("/admin") && !isLogin && !user) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/admin/login";
    redirect.searchParams.set("next", pathname);
    return NextResponse.redirect(redirect);
  }

  // Guests have accounts too, so signed in is not the same as admin. Only ask
  // the database when it matters: on the admin pages, with someone signed in.
  const isAdmin =
    pathname.startsWith("/admin") && user
      ? (await supabase.rpc("is_admin")).data === true
      : false;

  // Signed in, but not on the admins list — usually a guest's Google account.
  // The sign-in page says whose account this is and how to switch, where a
  // quiet bounce to /account made the dashboard look like it had vanished.
  if (pathname.startsWith("/admin") && !isLogin && user && !isAdmin) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/admin/login";
    redirect.search = "";
    redirect.searchParams.set("next", pathname);
    return NextResponse.redirect(redirect);
  }

  if (isLogin && isAdmin) {
    const redirect = request.nextUrl.clone();
    redirect.pathname = "/admin";
    redirect.search = "";
    return NextResponse.redirect(redirect);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|images/|.*\\.(?:svg|png|jpg|jpeg|webp)$).*)"],
};
