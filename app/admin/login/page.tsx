import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "@/components/LoginForm";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = {
  title: "Admin sign in — Ryder Restore",
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage() {
  // proxy.ts sends admins straight on to /admin, so anyone still signed in
  // here is on an account that is not on the admins list.
  let signedInAs: string | null = null;
  if (supabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    signedInAs = user?.email ?? null;
  }

  return (
    <div className="bg-bone">
      <section className="bg-ink pt-36 pb-28 md:pt-44 md:pb-32">
        <div className="shell">
          <p className="eyebrow text-clay">Operations</p>
          <h1 className="mt-6 max-w-3xl font-display text-section font-extralight text-bone">
            Sign in
          </h1>
          <p className="mt-8 max-w-lg text-base leading-relaxed text-mist">
            The roster holds guest names, emails and phone numbers, so it stays behind a login.
          </p>
        </div>
      </section>

      <div className="shell py-20 md:py-28">
        {signedInAs && (
          <div
            role="status"
            className="mx-auto mb-8 max-w-md rounded-2xl border border-clay bg-linen/60 p-6 text-sm leading-relaxed text-stone"
          >
            <p>
              You are signed in as <span className="break-all text-ink">{signedInAs}</span>. That
              account is not an admin, so the roster stays locked. Signing in below with the admin
              email switches accounts.
            </p>
            <Link
              href="/manage"
              className="mt-4 inline-block text-ink underline decoration-clay underline-offset-4 transition-colors hover:decoration-ink"
            >
              Looking for your own booking? Go to Manage booking
            </Link>
          </div>
        )}

        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>

        <div className="mx-auto mt-12 max-w-md border-t border-clay pt-8 text-center">
          <p className="text-sm leading-relaxed text-stone">
            Here to look around? The demo dashboard runs on sample data, with every button working
            and nothing saved.
          </p>
          <Link
            href="/demo"
            className="mt-5 inline-flex items-center gap-2 rounded-full border border-ember-700 px-5 py-2.5 text-sm font-medium text-ember-700 transition-colors hover:bg-ember-700 hover:text-bone"
          >
            View demo dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
