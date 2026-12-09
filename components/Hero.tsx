"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, MoveDown } from "lucide-react";

const FACTS = [
  { value: "60 min", label: "One-hour sessions" },
  { value: "8 seats", label: "Shared community bench" },
  { value: "85–95°C", label: "Wood-fired heat" },
];

const ease = [0.22, 1, 0.36, 1] as const;
/** Slower, longer-tailed curve — used for the backdrop only. */
const heroEase = [0.16, 1, 0.3, 1] as const;

export function Hero() {
  const reduceMotion = useReducedMotion();

  return (
    <section className="relative isolate flex min-h-[100svh] flex-col justify-end overflow-hidden bg-ink">
      {/* Slow fade and settle on load, so the lake arrives rather than snaps in. */}
      <motion.div
        aria-hidden
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 1.12 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: reduceMotion ? 0.6 : 3.2, ease: heroEase }}
        className="absolute inset-0 -z-20 bg-cover bg-center will-change-transform"
        style={{ backgroundImage: "url('/images/hero-rotorua.jpg')" }}
      />
      <motion.div
        aria-hidden
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reduceMotion ? 0.6 : 2.2, ease: heroEase }}
        className="absolute inset-0 -z-10 bg-gradient-to-b from-ink/45 via-ink/20 to-ink/80"
      />

      <div className="shell pt-28 pb-10 md:pt-36 md:pb-20">
        {/* Hero text rises into place but never starts invisible. framer-motion
            writes the initial state into the HTML, so opacity 0 hid the text until
            the JavaScript loaded: on a slow phone that pushed Largest Contentful
            Paint (the paragraph below, on mobile) to 6.3 s. */}
        <motion.p
          initial={{ y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease }}
          className="eyebrow text-clay"
        >
          Mobile wood-fired sauna · Aotearoa New Zealand
        </motion.p>

        <motion.h1
          initial={{ y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.08, ease }}
          className="mt-5 max-w-5xl font-display text-display font-extralight text-bone md:mt-6"
        >
          Restore Your{" "}
          <span className="block text-clay">Element</span>
        </motion.h1>

        <motion.p
          initial={{ y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.18, ease }}
          className="mt-6 max-w-xl text-base leading-relaxed text-mist md:mt-8 md:text-lg"
        >
          One hour of wood-fired community recovery. Eight seats around a single fire, cold water
          at the door, and a different corner of the Rotorua district every week.
        </motion.p>

        <motion.div
          initial={{ y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.28, ease }}
          className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5 md:mt-11"
        >
          <Link
            href="/book#booking"
            className="group inline-flex items-center gap-3 rounded-full bg-ember-700 px-8 py-4 text-sm font-medium text-bone transition-colors hover:bg-ember-600"
          >
            Reserve Your Seat
            <ArrowRight
              className="size-4 transition-transform duration-300 group-hover:translate-x-1"
              strokeWidth={1.75}
              aria-hidden
            />
          </Link>
          <Link
            href="/#locations"
            className="text-sm text-bone/75 underline decoration-bone/30 underline-offset-8 transition-colors hover:text-bone hover:decoration-bone"
          >
            See this week&rsquo;s pop-ups
          </Link>
        </motion.div>
      </div>

      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.9, delay: 0.4 }}
        className="border-t border-white/10 bg-ink/40 backdrop-blur-sm"
      >
        <div className="shell flex flex-col gap-6 py-5 sm:flex-row sm:items-center sm:justify-between sm:py-7">
          <dl className="grid grid-cols-3 gap-6 sm:gap-14">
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
          <span className="hidden items-center gap-2 text-xs text-mist-dim sm:inline-flex">
            <MoveDown className="size-3.5" strokeWidth={1.5} aria-hidden />
            Next session below
          </span>
        </div>
      </motion.div>
    </section>
  );
}
