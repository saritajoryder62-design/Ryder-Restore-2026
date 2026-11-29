import type { Metadata } from "next";
import { Suspense } from "react";
import { BookingFlow } from "@/components/BookingFlow";
import { PRICE_PER_SEAT, SEATS_PER_SESSION, SESSION_LENGTH_MINUTES } from "@/lib/data";
import { formatPrice } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Book a session — Ryder Restore",
  description:
    "Reserve one of eight seats in the mobile wood-fired sauna. Pick a beach, a date and an hour.",
};

const FACTS = [
  { value: `${SESSION_LENGTH_MINUTES} min`, label: "Session length" },
  { value: `${SEATS_PER_SESSION} seats`, label: "Shared bench" },
  { value: formatPrice(PRICE_PER_SEAT), label: "Per seat" },
];

export default function BookPage() {
  return (
    <div className="bg-bone">
      <section className="bg-ink pt-36 pb-20 md:pt-44 md:pb-24">
        <div className="shell">
          <p className="eyebrow text-clay">Reserve your seat</p>
          <h1 className="mt-6 max-w-3xl font-display text-section font-extralight text-bone">
            Choose your hour{" "}
            <span className="block text-mist-dim">by the water.</span>
          </h1>
          <p className="mt-8 max-w-lg text-base leading-relaxed text-mist">
            Every session is shared with up to seven other people. Book all eight seats and the
            trailer is yours alone.
          </p>

          <dl className="mt-12 grid max-w-lg grid-cols-3 gap-6 border-t border-white/10 pt-8">
            {FACTS.map((fact) => (
              <div key={fact.label}>
                <dt className="sr-only">{fact.label}</dt>
                <dd>
                  <span className="block font-display text-xl font-light text-bone">
                    {fact.value}
                  </span>
                  <span className="mt-1 block text-xs text-mist-dim">{fact.label}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Every "Book" link lands here rather than at the top of the hero. */}
      <div id="booking" className="scroll-mt-24 py-16 md:py-20">
        <Suspense
          fallback={
            <div className="shell py-24 text-sm text-stone" role="status">
              Loading the roster…
            </div>
          }
        >
          <BookingFlow />
        </Suspense>
      </div>
    </div>
  );
}
