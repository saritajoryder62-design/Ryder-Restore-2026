import type { ReactNode } from "react";

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

interface LegalPageProps {
  eyebrow: string;
  title: string;
  titleTail: string;
  lede: string;
  /** "YYYY-MM-DD" — bump it whenever the wording changes. */
  updated: string;
  /** The plain-language version, shown above the full text. */
  summary: ReactNode[];
  sections: LegalSection[];
}

/** "2026-10-24" -> "24 October 2026" */
function longDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-NZ", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Shared layout for the privacy policy and the terms: a short version up top, then numbered sections. */
export function LegalPage({
  eyebrow,
  title,
  titleTail,
  lede,
  updated,
  summary,
  sections,
}: LegalPageProps) {
  return (
    <div className="bg-bone">
      <section className="bg-ink pt-36 pb-20 md:pt-44 md:pb-24">
        <div className="shell">
          <p className="eyebrow text-clay">{eyebrow}</p>
          <h1 className="mt-6 max-w-3xl font-display text-section font-extralight text-bone">
            {title}{" "}
            <span className="block text-mist-dim">{titleTail}</span>
          </h1>
          <p className="mt-8 max-w-lg text-base leading-relaxed text-mist">{lede}</p>
          <p className="mt-6 text-xs text-mist-dim">
            Last updated <time dateTime={updated}>{longDate(updated)}</time>
          </p>
        </div>
      </section>

      <div className="shell grid gap-12 py-16 md:py-24 lg:grid-cols-[15rem_1fr] lg:gap-20">
        <aside className="hidden lg:block">
          <nav aria-label="On this page" className="sticky top-28">
            <p className="eyebrow text-stone">On this page</p>
            <ol className="mt-6 space-y-1 text-sm">
              {sections.map((section, index) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    className="flex gap-3 py-1.5 text-stone transition-colors hover:text-ink"
                  >
                    <span className="tabular-nums">{String(index + 1).padStart(2, "0")}</span>
                    {section.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        <div className="min-w-0 max-w-2xl">
          <div className="rounded-3xl border border-clay bg-linen/50 p-8 md:p-10">
            <h2 className="eyebrow text-stone">The short version</h2>
            <ul className="mt-6 space-y-4 text-[0.95rem] leading-relaxed text-smoke">
              {summary.map((item, index) => (
                <li key={index} className="flex gap-4">
                  <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-ember-700" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-14">
            {sections.map((section, index) => (
              <section
                key={section.id}
                id={section.id}
                aria-labelledby={`${section.id}-title`}
                className="border-t border-clay py-10 md:py-12"
              >
                <h2
                  id={`${section.id}-title`}
                  className="flex items-baseline gap-4 font-display text-xl font-light text-ink md:text-2xl"
                >
                  <span className="text-sm tabular-nums text-stone">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  {section.title}
                </h2>
                <div className="mt-5 space-y-4 text-[0.95rem] leading-relaxed text-smoke [&_a]:text-ember-700 [&_a]:underline [&_a]:underline-offset-4 [&_a:hover]:text-ember-600 [&_a[href^=mailto]]:whitespace-nowrap [&_h3]:pt-2 [&_h3]:font-medium [&_h3]:text-ink [&_li]:pl-1 [&_li::marker]:text-stone [&_strong]:font-medium [&_strong]:text-ink [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
                  {section.body}
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
