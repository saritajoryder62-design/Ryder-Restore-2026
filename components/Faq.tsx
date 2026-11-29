"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Plus } from "lucide-react";
import { FAQS } from "@/lib/data";
import { cn } from "@/lib/utils";
import { Reveal } from "@/components/Reveal";

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <section id="faq" className="bg-linen py-28 md:py-36">
      <div className="shell grid gap-14 lg:grid-cols-[0.8fr_1.2fr] lg:gap-24">
        <Reveal>
          <p className="eyebrow text-stone">Good to know</p>
          <h2 className="mt-6 font-display text-section font-extralight text-ink">
            Questions,{" "}
            <span className="block text-stone">answered.</span>
          </h2>
          <p className="mt-8 max-w-sm text-sm leading-relaxed text-stone">
            Still unsure? Email{" "}
            <a
              href="mailto:kia-ora@ryderrestore.co.nz"
              className="text-ink underline underline-offset-4 hover:text-stone"
            >
              kia-ora@ryderrestore.co.nz
            </a>{" "}
            and a human will write back the same day.
          </p>
        </Reveal>

        <div className="border-t border-clay">
          {FAQS.map((faq, index) => {
            const isOpen = open === index;
            return (
              <div key={faq.q} className="border-b border-clay">
                <h3>
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : index)}
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${index}`}
                    className="flex w-full items-start justify-between gap-8 py-7 text-left transition-colors hover:text-ink"
                  >
                    <span className="font-display text-lg font-light text-ink md:text-xl">
                      {faq.q}
                    </span>
                    <Plus
                      className={cn(
                        "mt-1 size-5 shrink-0 text-stone transition-transform duration-300",
                        isOpen && "rotate-45",
                      )}
                      strokeWidth={1.5}
                      aria-hidden
                    />
                  </button>
                </h3>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      id={`faq-panel-${index}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <p className="max-w-xl pr-10 pb-8 text-sm leading-relaxed text-stone">
                        {faq.a}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
