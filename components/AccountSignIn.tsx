"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Mail } from "lucide-react";
import { requestSignInLink } from "@/app/actions";
import { createClient } from "@/lib/supabase/client";

export function AccountSignIn({ expired, googleFailed = false }: { expired: boolean; googleFailed?: boolean }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Coming back from Google with the browser Back button restores this page as it
  // was left, so clear the in-flight state.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setSubmitting(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setError(null);
    const result = await requestSignInLink(email);
    setSubmitting(false);

    if (!result.ok) return setError(result.error);
    setSent(result.data);
  }

  async function signInWithGoogle() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    const { error: oauthError } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=/account` },
    });
    // On success the browser is already leaving for Google.
    if (oauthError) {
      setSubmitting(false);
      setError("Google sign-in is unavailable right now. Use an email link instead.");
    }
  }

  return (
    <div className="shell pb-28 lg:pb-36">
      <div className="mx-auto max-w-md">
        {sent ? (
          <div role="status" className="rounded-3xl border border-clay bg-linen/50 p-8 md:p-10">
            <span className="grid size-11 place-items-center rounded-full bg-ember-700 text-bone">
              <Mail className="size-5" strokeWidth={1.5} aria-hidden />
            </span>
            <h2 className="mt-6 font-display text-2xl font-extralight text-ink">Check your inbox.</h2>
            <p className="mt-3 text-sm leading-relaxed text-stone">
              {sent} It can take a minute, and sometimes lands in junk.
            </p>
            <button
              type="button"
              onClick={() => setSent(null)}
              className="mt-8 text-sm text-stone underline decoration-clay underline-offset-8 transition-colors hover:text-ink"
            >
              Use a different email
            </button>
          </div>
        ) : (
          <form
            onSubmit={submit}
            noValidate
            className="rounded-3xl border border-clay bg-linen/50 p-8 md:p-10"
            aria-label="Sign in to see your bookings"
          >
            {expired && (
              <p role="alert" className="mb-6 text-sm text-red-700">
                That link has expired or was already used. Ask for a fresh one below.
              </p>
            )}

            {googleFailed && (
              <p role="alert" className="mb-6 text-sm text-red-700">
                Google sign-in did not complete. Try again, or use an email link.
              </p>
            )}

            <button
              type="button"
              onClick={signInWithGoogle}
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-3 rounded-full border border-clay bg-bone px-7 py-3.5 text-sm font-medium text-ink transition-colors hover:border-stone disabled:cursor-not-allowed disabled:text-stone"
            >
              <svg viewBox="0 0 48 48" className="size-4" aria-hidden>
                <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
                <path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z" />
                <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
              </svg>
              Continue with Google
            </button>

            <div className="my-6 flex items-center gap-4 text-xs text-stone uppercase" aria-hidden>
              <span className="h-px flex-1 bg-clay" />
              or
              <span className="h-px flex-1 bg-clay" />
            </div>

            <label htmlFor="account-email" className="block text-xs tracking-[0.08em] text-stone uppercase">
              Email you booked with
            </label>
            <input
              id="account-email"
              type="email"
              autoComplete="email"
              value={email}
              placeholder="you@example.com"
              onChange={(event) => setEmail(event.target.value)}
              className="mt-2.5 w-full rounded-xl border border-clay bg-bone px-4 py-3 text-sm text-ink transition-colors placeholder:text-mist-dim hover:border-stone"
            />

            {error && (
              <p role="alert" className="mt-5 text-sm text-red-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="group mt-8 inline-flex items-center gap-3 rounded-full bg-ember-700 px-7 py-3.5 text-sm font-medium text-bone transition-colors hover:bg-ember-600 disabled:cursor-not-allowed disabled:bg-clay disabled:text-stone"
            >
              {submitting ? "Sending…" : "Email me a link"}
              {!submitting && (
                <ArrowRight
                  className="size-4 transition-transform duration-300 group-hover:translate-x-1"
                  strokeWidth={1.75}
                  aria-hidden
                />
              )}
            </button>

            <p className="mt-8 border-t border-clay pt-6 text-xs leading-relaxed text-stone">
              Only need to change one booking? Use your reference on the{" "}
              <Link href="/manage" className="text-ember-700 underline underline-offset-4">
                manage booking
              </Link>{" "}
              page instead.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
