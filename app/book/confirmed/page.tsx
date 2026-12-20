import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";
import { ARRIVAL_NOTES, PRICE_PER_SEAT } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import { bookingLookupAllowed } from "@/lib/rate-limit";
import { confirmAndNotify } from "@/lib/stripe/payments";
import { stripeConfigured } from "@/lib/stripe/client";
import type { BookingRow, LocationRow, SessionRow } from "@/lib/supabase/types";
import { endTime, formatDate, formatPrice, formatTime } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Booking confirmed — Ryder Restore",
  robots: { index: false },
};

/**
 * Where Stripe sends the guest after paying.
 *
 * The webhook is the source of truth, but it can land a second or two later
 * than the redirect, so this page verifies the Checkout Session itself. Both
 * paths call the same idempotent confirm, so whichever is first wins and the
 * guest never sees a half-finished booking.
 */
export default async function ConfirmedPage({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string; email?: string; checkout?: string }>;
}) {
  const { reference = "", email = "", checkout } = await searchParams;

  if (checkout && stripeConfigured()) {
    try {
      await confirmAndNotify(checkout);
    } catch (cause) {
      // The webhook will retry; the guest still gets their reference below.
      console.error("[stripe] confirm on return failed:", cause);
    }
  }

  const supabase = await createClient();
  // Only the service role key may call find_booking(), and it counts wrong tries.
  const { data } =
    reference && email && adminConfigured() && (await bookingLookupAllowed())
      ? await createAdminClient().rpc("find_booking", { p_reference: reference, p_email: email })
      : { data: null };

  // "No such booking" comes back as a row of nulls.
  const found = (Array.isArray(data) ? data[0] : data) as BookingRow | null;
  const row = found?.id ? found : null;

  const { data: sessionData } = row
    ? await supabase.from("sessions").select("*").eq("id", row.session_id).single()
    : { data: null };
  const session = sessionData as SessionRow | null;

  const { data: locationData } = session
    ? await supabase.from("locations").select("*").eq("id", session.location_id).single()
    : { data: null };
  const location = locationData as LocationRow | null;

  const paid = row?.status === "confirmed";

  return (
    <div className="bg-bone">
      <section className="bg-ink pt-36 pb-20 md:pt-44 md:pb-24">
        <div className="shell">
          <p className="eyebrow text-clay">{paid ? "Payment received" : "Almost there"}</p>
          <h1 className="mt-6 max-w-3xl font-display text-section font-extralight text-bone">
            {paid ? "You're on the bench." : "We're confirming your payment."}
          </h1>
        </div>
      </section>

      <div className="shell py-16 md:py-20">
        <div className="mx-auto max-w-2xl rounded-3xl border border-clay bg-linen/50 p-9 text-center md:p-14">
          {!row ? (
            <p className="text-sm leading-relaxed text-stone">
              We could not find that booking. If you have just paid, give it a moment and refresh —
              or look it up on the{" "}
              <Link href="/manage" className="text-ember-700 underline underline-offset-4">
                manage booking
              </Link>{" "}
              page.
            </p>
          ) : (
            <>
              <span className="mx-auto grid size-14 place-items-center rounded-full bg-ember-700 text-bone">
                <Check className="size-6" strokeWidth={1.75} aria-hidden />
              </span>

              <p className="mx-auto mt-8 max-w-md text-sm leading-relaxed text-stone">
                {paid
                  ? `Paid and confirmed. A receipt and confirmation are on their way to ${row.email}.`
                  : "Your payment is going through. This page will show as confirmed once Stripe finishes — refresh in a moment."}
              </p>

              <p className="mt-9 inline-flex rounded-full border border-ember-700 px-6 py-2.5 font-display text-lg font-light tracking-[0.16em] text-ink">
                {row.reference}
              </p>

              {session && location && (
                <dl className="mt-11 grid gap-5 border-t border-clay pt-9 text-left text-sm sm:grid-cols-2">
                  <Detail label="Location" value={location.name} />
                  <Detail label="Meet point" value={location.meet_point} />
                  <Detail label="Date" value={formatDate(session.date, { long: true })} />
                  <Detail
                    label="Time"
                    value={`${formatTime(String(session.start_time).slice(0, 5))} – ${endTime(
                      String(session.start_time).slice(0, 5),
                    )}`}
                  />
                  <Detail label="Seats" value={`${row.seats} of ${session.capacity}`} />
                  <Detail
                    label="Total paid"
                    value={formatPrice((row.amount_cents ?? row.seats * PRICE_PER_SEAT * 100) / 100)}
                  />
                </dl>
              )}

              <div className="mt-11 rounded-2xl border border-clay bg-bone p-7 text-left md:p-8">
                <h2 className="eyebrow text-stone">Before you arrive</h2>
                <ul className="mt-5 space-y-3">
                  {ARRIVAL_NOTES.map((note) => (
                    <li key={note} className="text-sm leading-relaxed text-ink">
                      {note}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-12 flex flex-col items-center justify-center gap-4 sm:flex-row">
                <Link
                  href={`/manage?reference=${encodeURIComponent(row.reference)}&email=${encodeURIComponent(row.email)}`}
                  className="rounded-full bg-ember-700 px-7 py-3.5 text-sm font-medium text-bone transition-colors hover:bg-ember-600"
                >
                  Reschedule or cancel
                </Link>
                <Link
                  href="/"
                  className="text-sm text-stone underline decoration-clay underline-offset-8 transition-colors hover:text-ink"
                >
                  Back to the homepage
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs tracking-[0.08em] text-stone uppercase">{label}</dt>
      <dd className="mt-1.5 text-ink">{value}</dd>
    </div>
  );
}
