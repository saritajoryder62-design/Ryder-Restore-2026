import Image from "next/image";
import Link from "next/link";
import { HERITAGE, WELLBEING_PILLARS } from "@/lib/data";
import { Reveal } from "@/components/Reveal";

export function About() {
  return (
    <section id="about" className="bg-bone py-28 md:py-36">
      <div className="shell">
        <div className="grid gap-16 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-24">
          <div>
            <Reveal>
              <p className="eyebrow text-stone">About us</p>
              <h2 className="mt-6 max-w-2xl font-display text-section font-extralight text-ink">
                A public sauna{" "}
                <span className="block text-stone">for the whole coast.</span>
              </h2>
              <p className="mt-8 max-w-lg text-base leading-relaxed text-stone">
                Ryder Restore is a wood-fired sauna on a trailer, run by people who kept driving
                two hours for a decent löyly and decided to bring one closer to home. The heat is
                the easy part. The reason we do it is the bench — eight people, an hour, no phones,
                and a conversation that would not have happened anywhere else.
              </p>
              <p className="mt-6 max-w-lg text-base leading-relaxed text-stone">
                We park where the community already gathers: surf clubs, lake fronts, reserves at
                the end of a main street. Sessions are priced for a weekly habit rather than a
                once-a-year treat, and every roster is published far enough ahead that a group can
                plan around it.
              </p>
            </Reveal>
          </div>

          <Reveal delay={0.08}>
            <div className="relative aspect-[4/5] overflow-hidden rounded-3xl">
              <Image
                src="/images/community.jpg"
                alt="Two people sharing a wood-fired sauna as steam rises off the stones"
                fill
                sizes="(min-width: 1024px) 44vw, 92vw"
                className="object-cover"
              />
            </div>
          </Reveal>
        </div>

        <div className="mt-24 grid gap-px border-t border-clay md:mt-28 md:grid-cols-3">
          {WELLBEING_PILLARS.map((pillar, index) => (
            <Reveal key={pillar.title} delay={index * 0.08}>
              <div className="border-b border-clay py-8 md:h-full md:border-b-0 md:py-10 md:pr-10">
                <h3 className="font-display text-xl font-light text-ink">{pillar.title}</h3>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-stone">{pillar.body}</p>
              </div>
            </Reveal>
          ))}
        </div>

        <div className="mt-24 md:mt-32">
          <Reveal>
            <p className="eyebrow text-stone">Older than any gym</p>
            <h2 className="mt-6 max-w-2xl font-display text-section font-extralight text-ink">
              Communal heat,{" "}
              <span className="block text-stone">four thousand years of it.</span>
            </h2>
            <p className="mt-8 max-w-2xl text-base leading-relaxed text-stone">
              Nothing about this is new. Cultures on nearly every continent worked out that heat,
              cold water and company belong together, and most of them made the bath a public
              building rather than a private one. We borrow the rhythm and credit where it came
              from.
            </p>
          </Reveal>

          <ol className="mt-14 space-y-px border-t border-clay">
            {HERITAGE.map((entry, index) => (
              <Reveal
                as="li"
                key={entry.place}
                delay={index * 0.06}
                className="grid gap-3 border-b border-clay py-8 md:grid-cols-[14rem_1fr] md:gap-10"
              >
                <div>
                  <h3 className="font-display text-xl font-light text-ink">{entry.place}</h3>
                  <p className="mt-1 text-xs tracking-[0.12em] text-stone uppercase">
                    {entry.era}
                  </p>
                </div>
                <p className="max-w-2xl text-sm leading-relaxed text-stone">{entry.body}</p>
              </Reveal>
            ))}
          </ol>

          <Reveal>
            <p className="mt-12 max-w-2xl text-sm leading-relaxed text-stone">
              Regular sauna bathing has been linked in Finnish population studies to better
              cardiovascular and sleep outcomes, but a session is not medical treatment and we do
              not sell it as one. If you are pregnant, unwell, or managing a heart or blood
              pressure condition, read the{" "}
              <Link href="/#faq" className="text-ink underline underline-offset-4 hover:text-stone">
                safety notes in our FAQs
              </Link>{" "}
              and talk to your GP first.
            </p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
