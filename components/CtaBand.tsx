import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  CANCELLATION_POLICY,
  PRICE_PER_SEAT,
  SEATS_PER_SESSION,
  SESSION_LENGTH_MINUTES,
} from "@/lib/data";
import { formatPrice } from "@/lib/utils";
import { Reveal } from "@/components/Reveal";

export function CtaBand() {
  return (
    <section className="relative isolate overflow-hidden bg-bark">
      <div
        aria-hidden
        className="absolute inset-0 -z-20 bg-cover bg-center opacity-40"
        style={{ backgroundImage: "url('/images/beach-dusk.jpg')" }}
      />
      <div aria-hidden className="absolute inset-0 -z-10 bg-ink/70" />

      <div className="shell py-28 text-center md:py-40">
        <Reveal>
          <p className="eyebrow text-clay">Next fire is lit</p>
          <h2 className="mx-auto mt-6 max-w-4xl font-display text-section font-extralight text-bone">
            Eight seats. One hour. {formatPrice(PRICE_PER_SEAT)} each.
          </h2>
          <p className="mx-auto mt-8 max-w-lg text-base leading-relaxed text-mist">
            Sessions run {SESSION_LENGTH_MINUTES} minutes with a maximum of {SEATS_PER_SESSION}{" "}
            people. {CANCELLATION_POLICY.short}
          </p>
          <Link
            href="/book#booking"
            className="group mt-12 inline-flex items-center gap-3 rounded-full bg-ember-700 px-9 py-4 text-sm font-medium text-bone transition-colors hover:bg-ember-600"
          >
            Reserve Your Seat
            <ArrowRight
              className="size-4 transition-transform duration-300 group-hover:translate-x-1"
              strokeWidth={1.75}
              aria-hidden
            />
          </Link>
        </Reveal>
      </div>
    </section>
  );
}
