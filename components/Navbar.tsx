"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Flame, LogOut, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";

const LINKS = [
  { href: "/#locations", label: "Locations" },
  { href: "/#about", label: "About" },
  { href: "/#themes", label: "Sessions" },
  { href: "/#expect", label: "What to Expect" },
  { href: "/#gallery", label: "Gallery" },
  { href: "/account", label: "My bookings" },
];

const DARK_HEADER_ROUTES = ["/", "/book", "/admin", "/admin/login", "/account"];

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  // undefined = still checking, null = signed out.
  const [signedInAs, setSignedInAs] = useState<string | null | undefined>(
    supabaseConfigured() ? undefined : null,
  );
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    if (!supabaseConfigured()) return;
    const supabase = createClient();

    // The Admin link is only a signpost — proxy.ts guards /admin itself. The
    // counter drops an answer that arrives after a newer sign-in or sign-out.
    let latest = 0;
    async function update(email: string | null) {
      const call = ++latest;
      setSignedInAs(email);
      const admin = email ? (await supabase.rpc("is_admin")).data === true : false;
      if (call === latest) setIsAdmin(admin);
    }

    supabase.auth.getUser().then(({ data }) => update(data.user?.email ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      // Supabase deadlocks if its own calls run inside this callback; defer.
      setTimeout(() => update(session?.user?.email ?? null), 0);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const links = isAdmin ? [...LINKS, { href: "/admin", label: "Admin" }] : LINKS;

  async function signInWithGoogle() {
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=/account` },
    });
    if (error) router.push("/account?link=google");
  }

  async function signOut() {
    await createClient().auth.signOut();
    setOpen(false);
    router.push("/");
    router.refresh();
  }

  // Every route opens on a dark band, so the bar starts transparent and only
  // picks up its background once you scroll off it.
  const overHero = DARK_HEADER_ROUTES.includes(pathname) && !scrolled;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Lock body scroll and wire up Escape while the drawer is open.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-50 transition-colors duration-500",
        overHero
          ? "bg-transparent"
          : "border-b border-clay/70 bg-bone/85 backdrop-blur-md supports-[backdrop-filter]:bg-bone/70",
      )}
    >
      <nav
        aria-label="Primary"
        className="shell flex h-20 items-center justify-between gap-6 md:h-24"
      >
        <Link
          href="/"
          className={cn(
            "group flex items-center gap-2.5 transition-colors",
            overHero ? "text-bone" : "text-ink",
          )}
        >
          <Flame
            className="size-5 text-ember-500 transition-transform duration-500 group-hover:-translate-y-0.5"
            strokeWidth={1.5}
            aria-hidden
          />
          <span className="font-display text-[0.95rem] font-medium tracking-[0.24em] uppercase">
            Ryder Restore
          </span>
        </Link>

        <div className="hidden items-center gap-9 lg:flex">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                // Underline sweeps in from the left and retreats to the right.
                "relative text-sm transition-colors after:absolute after:-bottom-1.5 after:left-0",
                "after:h-px after:w-full after:origin-right after:scale-x-0 after:bg-current",
                "after:transition-transform after:duration-500 after:ease-[cubic-bezier(0.22,1,0.36,1)]",
                "hover:after:origin-left hover:after:scale-x-100",
                "focus-visible:after:origin-left focus-visible:after:scale-x-100",
                overHero ? "text-bone/80 hover:text-bone" : "text-stone hover:text-ink",
              )}
            >
              {link.label}
            </Link>
          ))}
          {signedInAs ? (
            <button
              type="button"
              onClick={signOut}
              title={signedInAs}
              className={cn(
                "inline-flex items-center gap-2 text-sm transition-colors",
                overHero ? "text-bone/80 hover:text-bone" : "text-stone hover:text-ink",
              )}
            >
              <LogOut className="size-4" strokeWidth={1.5} aria-hidden />
              Sign out
            </button>
          ) : (
            signedInAs === null && (
              <button
                type="button"
                onClick={signInWithGoogle}
                className={cn(
                  "text-sm transition-colors",
                  overHero ? "text-bone/80 hover:text-bone" : "text-stone hover:text-ink",
                )}
              >
                Sign in with Google
              </button>
            )
          )}
          <Link
            href="/book#booking"
            className={cn(
              "rounded-full border px-6 py-2.5 text-sm font-medium transition-colors",
              overHero
                ? "border-bone/70 text-bone hover:border-bone hover:bg-bone hover:text-ink"
                : "border-ember-700 bg-ember-700 text-bone hover:bg-ember-600 hover:border-ember-600",
            )}
          >
            Book Session
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="mobile-menu"
          className={cn(
            "grid size-11 place-items-center rounded-full border transition-colors lg:hidden",
            overHero
              ? "border-bone/40 text-bone hover:border-bone"
              : "border-clay text-ink hover:border-stone",
          )}
        >
          <Menu className="size-5" strokeWidth={1.5} />
        </button>
      </nav>

      <AnimatePresence>
        {open && (
          <motion.div
            className="fixed inset-0 z-50 lg:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setOpen(false)}
              className="absolute inset-0 h-full w-full cursor-default bg-ink/70 backdrop-blur-sm"
            />

            <motion.div
              id="mobile-menu"
              role="dialog"
              aria-modal="true"
              aria-label="Site menu"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "tween", duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-y-0 right-0 flex w-[min(22rem,88vw)] flex-col bg-bark px-8 pt-8 pb-10"
            >
              <div className="flex items-center justify-between">
                <span className="eyebrow text-mist-dim">Menu</span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close menu"
                  autoFocus
                  className="grid size-11 place-items-center rounded-full border border-white/15 text-bone transition-colors hover:border-bone"
                >
                  <X className="size-5" strokeWidth={1.5} />
                </button>
              </div>

              <div className="mt-14 flex flex-col gap-1">
                {links.map((link, index) => (
                  <motion.div
                    key={link.href}
                    initial={{ opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.08 + index * 0.06, duration: 0.4 }}
                  >
                    <Link
                      href={link.href}
                      onClick={() => setOpen(false)}
                      className="block border-b border-white/10 py-5 font-display text-2xl font-light text-bone transition-[color,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:translate-x-2 hover:text-clay"
                    >
                      {link.label}
                    </Link>
                  </motion.div>
                ))}
              </div>

              {signedInAs ? (
                <button
                  type="button"
                  onClick={signOut}
                  className="mt-8 py-3 text-left text-sm text-mist transition-colors hover:text-bone"
                >
                  Sign out ({signedInAs})
                </button>
              ) : (
                signedInAs === null && (
                  <button
                    type="button"
                    onClick={signInWithGoogle}
                    className="mt-8 rounded-full border border-white/25 px-6 py-4 text-center text-sm font-medium text-bone transition-colors hover:border-bone"
                  >
                    Sign in with Google
                  </button>
                )
              )}

              <Link
                href="/book#booking"
                onClick={() => setOpen(false)}
                className="mt-auto rounded-full bg-ember-700 px-6 py-4 text-center text-sm font-medium text-bone transition-colors hover:bg-ember-600"
              >
                Book Session
              </Link>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
