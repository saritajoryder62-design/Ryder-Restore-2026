import Link from "next/link";
import { Flame } from "lucide-react";
import { SOCIALS, type SaunaLocation } from "@/lib/data";
import { formatDate } from "@/lib/utils";

export function Footer({ locations }: { locations: SaunaLocation[] }) {
  return (
    <footer className="bg-ink text-mist">
      <div className="shell grid gap-14 py-20 md:py-24 lg:grid-cols-[1.2fr_1fr_1fr_1fr] lg:gap-10">
        <div className="max-w-sm">
          <div className="flex items-center gap-2.5 text-bone">
            <Flame className="size-5 text-ember-500" strokeWidth={1.5} aria-hidden />
            <span className="font-display text-[0.95rem] font-medium tracking-[0.24em] uppercase">
              Ryder Restore
            </span>
          </div>
          <p className="mt-6 text-sm leading-relaxed text-mist-dim">
            A mobile wood-fired sauna touring the beaches and lakefronts of Aotearoa. One hour,
            eight seats, one fire.
          </p>
          <Link
            href="/book#booking"
            className="mt-8 inline-flex rounded-full bg-ember-700 px-6 py-3 text-sm font-medium text-bone transition-colors hover:bg-ember-600"
          >
            Book Session
          </Link>
        </div>

        <div>
          <h2 className="eyebrow text-mist-dim">Where we park</h2>
          <ul className="mt-6 space-y-4 text-sm">
            {locations.map((location) => (
              <li key={location.id}>
                <Link
                  href="/book#booking"
                  className="inline-block py-1 text-bone transition-colors hover:text-clay"
                >
                  {location.name}
                </Link>
                {location.dates[0] && (
                  <p className="mt-1 text-xs text-mist-dim">
                    Next: {formatDate(location.dates[0])}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h2 className="eyebrow text-mist-dim">Visit</h2>
          <ul className="mt-6 space-y-4 text-sm">
            <li>
              <Link href="/#about" className="inline-block py-1 text-bone transition-colors hover:text-clay">
                About us
              </Link>
            </li>
            <li>
              <Link href="/#themes" className="inline-block py-1 text-bone transition-colors hover:text-clay">
                Themed sessions
              </Link>
            </li>
            <li>
              <Link href="/#expect" className="inline-block py-1 text-bone transition-colors hover:text-clay">
                What to expect
              </Link>
            </li>
            <li>
              <Link href="/#etiquette" className="inline-block py-1 text-bone transition-colors hover:text-clay">
                Sauna etiquette
              </Link>
            </li>
            <li>
              <Link href="/#gallery" className="inline-block py-1 text-bone transition-colors hover:text-clay">
                Gallery
              </Link>
            </li>
            <li>
              <Link href="/#faq" className="inline-block py-1 text-bone transition-colors hover:text-clay">
                FAQs
              </Link>
            </li>
            <li>
              <Link href="/manage" className="inline-block py-1 text-bone transition-colors hover:text-clay">
                Manage a booking
              </Link>
            </li>
            <li>
              <Link href="/admin" className="inline-block py-1 text-bone transition-colors hover:text-clay">
                Admin portal
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h2 className="eyebrow text-mist-dim">Follow the fire</h2>
          <ul className="mt-6 space-y-4 text-sm">
            {SOCIALS.map((social) => (
              <li key={social.handle}>
                <a
                  href={social.href}
                  aria-label={social.label}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block py-1 text-bone transition-colors hover:text-clay"
                >
                  {social.handle}
                </a>
              </li>
            ))}
            <li>
              <a
                href="mailto:kia-ora@ryderrestore.co.nz"
                className="inline-block py-1 text-bone transition-colors hover:text-clay"
              >
                kia-ora@ryderrestore.co.nz
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="shell flex flex-col gap-3 py-8 text-xs text-mist-dim sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Ryder Restore. Aotearoa New Zealand.</p>
          <nav aria-label="Legal" className="flex gap-6">
            <Link href="/privacy" className="py-1 transition-colors hover:text-bone">
              Privacy policy
            </Link>
            <Link href="/terms" className="py-1 transition-colors hover:text-bone">
              Terms and conditions
            </Link>
          </nav>
          <p>Wood-fired, mobile, eight seats at a time.</p>
        </div>
      </div>
    </footer>
  );
}
