import Image from "next/image";
import { Reveal } from "@/components/Reveal";

const ROUNDS = [
  {
    step: "01",
    title: "Heat",
    body: "Twelve to fifteen minutes on the bench with löyly poured every ten. Sit low while you find your range.",
  },
  {
    step: "02",
    title: "Plunge",
    body: "Straight out the door into the sea or the lake. Ninety seconds is plenty — the shock is the medicine.",
  },
  {
    step: "03",
    title: "Rest",
    body: "Wrap up, drink water, let your breath settle. Then round two, and a third if the fire is holding.",
  },
];

export function Ritual() {
  return (
    <section className="bg-linen py-28 md:py-36">
      <div className="shell grid gap-16 lg:grid-cols-[1fr_1.05fr] lg:items-center lg:gap-24">
        <Reveal>
          <div className="relative aspect-[4/5] overflow-hidden rounded-3xl">
            <Image
              src="/images/sauna-exterior.jpg"
              alt="The cedar-clad Ryder Restore sauna trailer parked by the water at dusk"
              fill
              sizes="(min-width: 1024px) 44vw, 92vw"
              className="object-cover"
            />
          </div>
        </Reveal>

        <div>
          <Reveal>
            <p className="eyebrow text-stone">The ritual</p>
            <h2 className="mt-6 font-display text-section font-extralight text-ink">
              Three rounds,{" "}
              <span className="block text-stone">sixty minutes.</span>
            </h2>
            <p className="mt-8 max-w-lg text-base leading-relaxed text-stone">
              The trailer is cedar-lined and heated by a single firebox we light ninety minutes
              before you arrive. Everything after that is rhythm.
            </p>
          </Reveal>

          <ol className="mt-14 space-y-px border-t border-clay">
            {ROUNDS.map((round, index) => (
              <Reveal
                as="li"
                key={round.step}
                delay={index * 0.08}
                className="flex gap-6 border-b border-clay py-8 md:gap-10"
              >
                <span className="font-display text-sm font-light tabular-nums text-stone">
                  {round.step}
                </span>
                <div>
                  <h3 className="font-display text-xl font-light text-ink">{round.title}</h3>
                  <p className="mt-2.5 max-w-md text-sm leading-relaxed text-stone">
                    {round.body}
                  </p>
                </div>
              </Reveal>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
