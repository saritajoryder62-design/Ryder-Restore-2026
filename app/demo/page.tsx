import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { DemoAdmin } from "@/components/DemoAdmin";
import { buildDemoAdmin } from "@/lib/demo-admin";
import { nzToday } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Admin demo — Ryder Restore",
  description: "The Ryder Restore admin dashboard on sample data. Try anything; nothing saves.",
  robots: { index: false, follow: false },
};

// The admin dashboard on made-up data, open to anyone (see components/DemoAdmin.tsx).
// Nothing here reads the database: no real guest's details can appear.
export default async function DemoPage() {
  // The roster is built around today's date, so render per request, not at build.
  await connection();
  const data = buildDemoAdmin(nzToday(), new Date());

  return (
    <div className="bg-bone">
      <section className="bg-ink pt-36 pb-28 md:pt-44 md:pb-32">
        <div className="shell">
          <p className="eyebrow text-clay">Operations · Demo</p>
          <h1 className="mt-6 max-w-3xl font-display text-section font-extralight text-bone">
            The roster
          </h1>
          <p className="mt-8 max-w-lg text-base leading-relaxed text-mist">
            This is the owner&rsquo;s dashboard running on sample data. Every button works, but
            nothing is saved, emailed, charged or sent to the AI. Reload the page to start over.
          </p>
          <p
            role="note"
            className="mt-8 inline-flex flex-wrap items-center gap-x-3 gap-y-1 rounded-full border border-ember-600 px-5 py-2 text-sm text-bone"
          >
            <span className="font-medium tracking-[0.16em] text-ember-600 uppercase">Demo</span>
            <span>Names, emails and bookings here are made up.</span>
            <Link
              href="/admin/login"
              className="text-mist underline decoration-stone underline-offset-4 transition-colors hover:text-bone"
            >
              Owner sign in
            </Link>
          </p>
        </div>
      </section>

      <DemoAdmin initial={data} />
    </div>
  );
}
