import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { SESSION_THEMES } from "@/lib/data";
import { Reveal } from "@/components/Reveal";

export function Themes() {
  return (
    <section id="themes" className="bg-linen py-28 md:py-36">
      <div className="shell">
        <Reveal className="max-w-3xl">
          <p className="eyebrow text-stone">Themed sessions</p>
          <h2 className="mt-6 font-display text-section font-extralight text-ink">
            Same fire,{" "}
            <span className="block text-stone">five different rooms.</span>
          </h2>
          <p className="mt-8 max-w-xl text-base leading-relaxed text-stone">
            Every session runs the same hour, the same heat and the same rules. What changes is who
            is on the bench and how much talking happens. Each slot on the roster is labelled, so
            you know before you book.
          </p>
        </Reveal>

        <ul className="mt-16 grid gap-px border-t border-clay md:mt-20 md:grid-cols-2">
          {SESSION_THEMES.map((theme, index) => (
            <Reveal
              as="li"
              key={theme.name}
              delay={index * 0.06}
              className="flex h-full flex-col border-b border-clay py-8 md:py-10 md:pr-12"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                <h3 className="font-display text-2xl font-light text-ink">{theme.name}</h3>
                <p className="text-xs tracking-[0.12em] text-stone uppercase">
                  {theme.audience}
                </p>
              </div>
              <p className="mt-4 max-w-lg text-sm leading-relaxed text-stone">{theme.body}</p>
            </Reveal>
          ))}
        </ul>

        <Reveal>
          <p className="mt-12 max-w-2xl text-sm leading-relaxed text-stone">
            Booking the whole trailer for a club, a hapū, a workplace or a birthday? Take all eight
            seats and the hour is yours to run however you like.{" "}
            <Link
              href="/book#booking"
              className="inline-flex items-center gap-1 text-ink underline underline-offset-4 hover:text-stone"
            >
              See the roster
              <ArrowUpRight className="size-3.5" strokeWidth={1.75} aria-hidden />
            </Link>
          </p>
        </Reveal>
      </div>
    </section>
  );
}
