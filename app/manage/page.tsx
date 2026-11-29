import type { Metadata } from "next";
import { Suspense } from "react";
import { ManageBooking } from "@/components/ManageBooking";

export const metadata: Metadata = {
  title: "Manage your booking — Ryder Restore",
  description: "Move or cancel a Ryder Restore sauna booking with your reference and email.",
};

export default function ManagePage() {
  return (
    <div className="bg-bone">
      <section className="bg-ink pt-36 pb-20 md:pt-44 md:pb-24">
        <div className="shell">
          <p className="eyebrow text-clay">Your booking</p>
          <h1 className="mt-6 max-w-3xl font-display text-section font-extralight text-bone">
            Change of plans{" "}
            <span className="block text-mist-dim">is no drama.</span>
          </h1>
          <p className="mt-8 max-w-lg text-base leading-relaxed text-mist">
            Move to another hour or release your seats. Both take a moment, and we will email you
            either way.
          </p>
        </div>
      </section>

      <div className="py-16 md:py-20">
        <Suspense
          fallback={
            <div className="shell py-24 text-sm text-stone" role="status">
              Loading…
            </div>
          }
        >
          <ManageBooking />
        </Suspense>
      </div>
    </div>
  );
}
