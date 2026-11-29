import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { supabaseConfigured } from "@/lib/supabase/env";
import { getBookings } from "@/lib/roster";
import { AccountSignIn } from "@/components/AccountSignIn";
import { MyBookings } from "@/components/MyBookings";

export const metadata: Metadata = {
  title: "My bookings — Ryder Restore",
  description: "See your upcoming Ryder Restore sauna sessions, and move or cancel a booking.",
  robots: { index: false, follow: false },
};

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ link?: string }>;
}) {
  const { link } = await searchParams;

  let email: string | null = null;
  if (supabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    email = user?.email?.toLowerCase() ?? null;
  }

  const bookings = email ? await getBookings() : [];

  return (
    <div className="bg-bone">
      <section className="bg-ink pt-36 pb-20 md:pt-44 md:pb-24">
        <div className="shell">
          <p className="eyebrow text-clay">My bookings</p>
          <h1 className="mt-6 max-w-3xl font-display text-section font-extralight text-bone">
            {email ? "Your time on the bench." : "Sign in with your email."}{" "}
            {!email && <span className="block text-mist-dim">No password needed.</span>}
          </h1>
          <p className="mt-8 max-w-lg text-base leading-relaxed text-mist">
            {email
              ? "Every session booked under your email, soonest first. Move or cancel any of them yourself."
              : "We will email you a link. Tap it and you will see every session you have booked with us."}
          </p>
        </div>
      </section>

      <div className="py-16 md:py-20">
        {email ? (
          <MyBookings email={email} bookings={bookings} />
        ) : (
          <AccountSignIn expired={link === "expired"} googleFailed={link === "google"} />
        )}
      </div>
    </div>
  );
}
