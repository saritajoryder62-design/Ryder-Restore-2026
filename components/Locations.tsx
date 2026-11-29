"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, MapPin } from "lucide-react";
import { SEATS_PER_SESSION } from "@/lib/data";
import { formatDate, formatTime, slotPhase } from "@/lib/utils";
import { useBookings } from "@/components/BookingProvider";
import { useNow } from "@/components/useNow";
import { Reveal } from "@/components/Reveal";
import { SeatBadge } from "@/components/SeatBadge";

export function Locations() {
  const { locations, upcoming, seatsLeft } = useBookings();
  const now = useNow();

  return (
    <section id="locations" className="bg-bone py-28 md:py-36">
      <div className="shell">
        <Reveal className="max-w-3xl">
          <p className="eyebrow text-stone">Where we park</p>
          <h2 className="mt-6 font-display text-section font-extralight text-ink">
            Three places we park,{" "}
            <span className="block text-stone">one travelling fire.</span>
          </h2>
          <p className="mt-8 max-w-xl text-base leading-relaxed text-stone">
            The trailer moves through the week between the farm, the lake and the coast. Pick the
            water you want to plunge into, then choose an hour that suits — sunrise before work, or
            the last light of the day.
          </p>
        </Reveal>

        <div className="mt-16 grid gap-8 md:mt-20 md:grid-cols-2 md:gap-10">
          {locations.map((location, index) => {
            // A session drops off the list once it has started.
            const sessions = upcoming
              .filter(
                (s) =>
                  s.locationId === location.id &&
                  (now === null || slotPhase(s.date, s.start, now) !== "started"),
              )
              .slice(0, 3);

            return (
              <Reveal key={location.id} delay={index * 0.08}>
                <article className="group flex h-full flex-col overflow-hidden rounded-3xl border border-clay bg-linen/40">
                  <div className="relative aspect-[16/10] overflow-hidden">
                    <Image
                      src={location.image}
                      alt={`${location.name}, ${location.region}`}
                      fill
                      sizes="(min-width: 768px) 46vw, 92vw"
                      className="object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-105"
                    />
                    <div
                      aria-hidden
                      className="absolute inset-0 bg-gradient-to-t from-ink/70 via-ink/10 to-transparent"
                    />
                    <p className="absolute bottom-5 left-6 eyebrow text-bone/90">
                      {location.region}
                    </p>
                  </div>

                  <div className="flex flex-1 flex-col p-7 md:p-9">
                    <h3 className="font-display text-2xl font-light text-ink md:text-[1.75rem]">
                      {location.name}
                    </h3>
                    <p className="mt-4 text-sm leading-relaxed text-stone">{location.blurb}</p>

                    <p className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-stone">
                      <MapPin className="mt-px size-3.5 shrink-0 text-stone" strokeWidth={1.5} aria-hidden />
                      {location.meetPoint}
                    </p>

                    <ul className="mt-7 space-y-px border-t border-clay pt-2">
                      {sessions.map((session) => (
                        <li key={session.id}>
                          <Link
                            href={`/book?session=${session.id}#booking`}
                            className="flex items-center justify-between gap-4 rounded-xl px-3 py-3 -mx-3 transition-colors hover:bg-linen"
                          >
                            <span className="text-sm text-ink">
                              <time dateTime={session.date}>{formatDate(session.date)}</time>
                              <span className="text-stone"> · {formatTime(session.start)}</span>
                            </span>
                            <SeatBadge
                              left={seatsLeft(session.id)}
                              capacity={SEATS_PER_SESSION}
                              tone="light"
                              closed={session.status === "closed"}
                              phase={
                                now === null ? "open" : slotPhase(session.date, session.start, now)
                              }
                            />
                          </Link>
                        </li>
                      ))}
                      {sessions.length === 0 && (
                        <li className="py-3 text-sm text-stone">
                          No sessions here yet. New dates go up a week at a time.
                        </li>
                      )}
                    </ul>

                    <Link
                      href={`/book#booking`}
                      className="mt-8 inline-flex w-fit items-center gap-2.5 rounded-full border border-ember-700 px-6 py-3 text-sm font-medium text-ink transition-colors hover:bg-ember-700 hover:text-bone"
                    >
                      {location.dates.length > 0 ? `All ${location.dates.length} dates` : "See all dates"}
                      <ArrowUpRight className="size-4" strokeWidth={1.75} aria-hidden />
                    </Link>
                  </div>
                </article>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
