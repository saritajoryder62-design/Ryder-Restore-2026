"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { signIn } from "@/app/actions";
import { adminReturnPath } from "@/lib/utils";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = adminReturnPath(params.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setError(null);

    const result = await signIn(email, password);

    if (!result.ok) {
      setError(result.error);
      setSubmitting(false);
      return;
    }

    // Only ever bounce back inside this site.
    router.replace(next);
    router.refresh();
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="mx-auto max-w-md rounded-3xl border border-clay bg-linen/50 p-8 md:p-10"
      aria-label="Admin sign in"
    >
      <label htmlFor="email" className="block text-xs tracking-[0.08em] text-stone uppercase">
        Email
      </label>
      <input
        id="email"
        type="email"
        autoComplete="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        className="mt-2.5 w-full rounded-xl border border-clay bg-bone px-4 py-3 text-sm text-ink transition-colors hover:border-stone"
      />

      <label
        htmlFor="password"
        className="mt-6 block text-xs tracking-[0.08em] text-stone uppercase"
      >
        Password
      </label>
      <div className="relative mt-2.5">
        <input
          id="password"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="w-full rounded-xl border border-clay bg-bone py-3 pr-12 pl-4 text-sm text-ink transition-colors hover:border-stone"
        />
        <button
          type="button"
          onClick={() => setShowPassword((shown) => !shown)}
          aria-label={showPassword ? "Hide password" : "Show password"}
          aria-pressed={showPassword}
          aria-controls="password"
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-stone transition-colors hover:text-ink"
        >
          {showPassword ? (
            <EyeOff className="size-4" strokeWidth={1.75} aria-hidden />
          ) : (
            <Eye className="size-4" strokeWidth={1.75} aria-hidden />
          )}
        </button>
      </div>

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
        {submitting ? "Signing in…" : "Sign in"}
        {!submitting && (
          <ArrowRight
            className="size-4 transition-transform duration-300 group-hover:translate-x-1"
            strokeWidth={1.75}
            aria-hidden
          />
        )}
      </button>
    </form>
  );
}
