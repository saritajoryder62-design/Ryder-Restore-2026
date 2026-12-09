import { ETIQUETTE } from "@/lib/data";
import { Reveal } from "@/components/Reveal";

export function Etiquette() {
  return (
    <section id="etiquette" className="bg-ink py-28 text-mist md:py-36">
      <div className="shell">
        <Reveal className="max-w-3xl">
          <p className="eyebrow text-clay">Sauna etiquette</p>
          <h2 className="mt-6 font-display text-section font-extralight text-bone">
            Eight rules,{" "}
            <span className="block text-mist-dim">and none of them are difficult.</span>
          </h2>
          <p className="mt-8 max-w-xl text-base leading-relaxed text-mist">
            A shared sauna works on manners rather than signage. Read these once before your first
            session and you will fit straight in — the crew will run through them again at the fire
            briefing.
          </p>
        </Reveal>

        <ol className="mt-16 grid gap-px border-t border-white/10 md:mt-20 md:grid-cols-2">
          {ETIQUETTE.map((rule, index) => (
            <Reveal
              as="li"
              key={rule.title}
              delay={index * 0.05}
              className="flex h-full gap-6 border-b border-white/10 py-8 md:gap-8 md:py-10 md:pr-12"
            >
              <span className="font-display text-sm font-light tabular-nums text-clay">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div>
                <h3 className="font-display text-xl font-light text-bone">{rule.title}</h3>
                <p className="mt-2.5 max-w-md text-sm leading-relaxed text-mist">{rule.body}</p>
              </div>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}
