import Image from "next/image";
import { GALLERY } from "@/lib/data";
import { cn } from "@/lib/utils";
import { Reveal } from "@/components/Reveal";

export function Gallery() {
  return (
    <section id="gallery" className="bg-bone py-28 md:py-36">
      <div className="shell">
        <Reveal className="max-w-3xl">
          <p className="eyebrow text-stone">Gallery</p>
          <h2 className="mt-6 font-display text-section font-extralight text-ink">
            Smoke, salt{" "}
            <span className="block text-stone">and a warm bench.</span>
          </h2>
        </Reveal>

        <div className="mt-16 grid gap-4 md:mt-20 md:auto-rows-[13rem] md:grid-cols-6">
          {GALLERY.map((item, index) => (
            <Reveal
              key={item.src + item.caption}
              delay={index * 0.06}
              className={cn("group relative overflow-hidden rounded-2xl", item.span)}
            >
              <div className="relative h-64 w-full md:h-full">
                <Image
                  src={item.src}
                  alt={`${item.caption} — ${item.detail}`}
                  fill
                  sizes="(min-width: 768px) 45vw, 92vw"
                  className="object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-105"
                />
                <div
                  aria-hidden
                  className="absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/20 to-transparent"
                />
                <figcaption className="absolute inset-x-0 bottom-0 p-6">
                  <p className="font-display text-base font-light text-bone">{item.caption}</p>
                  <p className="mt-1 text-xs leading-relaxed text-mist">{item.detail}</p>
                </figcaption>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
