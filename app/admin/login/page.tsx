import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/LoginForm";

export const metadata: Metadata = {
  title: "Admin sign in — Ryder Restore",
  robots: { index: false, follow: false },
};

export default function AdminLoginPage() {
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
        <Suspense fallback={null}>
          <LoginForm />
        </Suspense>
      </div>
    </div>
  );
}
