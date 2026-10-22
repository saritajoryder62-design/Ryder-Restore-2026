import type { Metadata } from "next";
import { AdminDashboard } from "@/components/AdminDashboard";
import { getBookings } from "@/lib/roster";

export const metadata: Metadata = {
  title: "Admin — Ryder Restore",
  description: "Manage the sauna roster: sessions, seats, bookings and refunds.",
};

export default async function AdminPage() {
  // proxy.ts has already checked this is an admin, so RLS returns every booking.
  const bookings = await getBookings();

  return (
    <div className="bg-bone">
      <section className="bg-ink pt-36 pb-28 md:pt-44 md:pb-32">
        <div className="shell">
          <p className="eyebrow text-clay">Operations</p>
          <h1 className="mt-6 max-w-3xl font-display text-section font-extralight text-bone">
            The roster
          </h1>
          <p className="mt-8 max-w-lg text-base leading-relaxed text-mist">
            Every session the trailer is running, who is on the bench, and how many seats are
            still going. Changes save straight to the database.
          </p>
        </div>
      </section>

      <AdminDashboard bookings={bookings} />
    </div>
  );
}
