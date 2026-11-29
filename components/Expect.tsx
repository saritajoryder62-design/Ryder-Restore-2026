import Image from "next/image";
import { Check } from "lucide-react";
import { EXPECT_CARDS } from "@/lib/data";
import { Reveal } from "@/components/Reveal";

export function Expect() {
  return (
    <section id="expect" className="bg-ink py-28 text-mist md:py-36">
      <div className="shell">
        <Reveal className="max-w-3xl">
          <p className="eyebrow text-clay">What to expect</p>
          <h2 className="mt-6 font-display text-section font-extralight text-bone">
            Your first hour,{" "}
            <span className="block text-mist-dim">start to finish.</span>
          </h2>
          <p className="mt-8 max-w-xl text-base leading-relaxed text-mist">
            No membership, no etiquette exam. Turn up with a towel and we will walk you through
            the rest at the door.
          </p>
        </Reveal>

        <div className="mt-16 grid gap-px overflow-hidden rounded-3xl border border-white/10 bg-white/10 md:mt-20 md:grid-cols-3">
          {EXPECT_CARDS.map((card, index) => (
            <Reveal key={card.title} delay={index * 0.1} className="bg-ink">
              <article className="flex h-full flex-col">
                <div className="relative aspect-[4/3] overflow-hidden">
                  <Image
                    src={card.image}
                    alt={card.alt}
                    fill
                    sizes="(min-width: 768px) 32vw, 92vw"
                    className="object-cover"
                  />
                  <div aria-hidden className="absolute inset-0 bg-ink/25" />
                </div>

                <div className="flex flex-1 flex-col p-8 md:p-10">
                  <h3 className="font-display text-xl font-light text-bone">{card.title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-mist-dim">{card.summary}</p>

                  <ul className="mt-8 space-y-4">
                    {card.items.map((item) => (
                      <li key={item} className="flex gap-3 text-sm leading-relaxed text-mist">
                        <Check
                          className="mt-0.5 size-4 shrink-0 text-clay"
                          strokeWidth={1.75}
                          aria-hidden
                        />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
