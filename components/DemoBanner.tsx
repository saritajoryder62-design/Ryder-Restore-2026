// "Demo — sample data" bar, shown on every page of the demo deployment only //
// Pinned to the bottom so it never sits under the fixed navbar. The spacer
// after it keeps the last of the footer from being hidden behind it.

export function DemoBanner() {
  return (
    <>
      <div aria-hidden className="h-12" />
      <div
        role="note"
        aria-label="Demo site"
        className="fixed inset-x-0 bottom-0 z-[55] flex h-12 items-center justify-center gap-3 bg-ember-600 px-4 text-center text-sm text-bone shadow-[0_-4px_16px_rgb(15_12_10/0.25)]"
      >
        <span className="font-medium tracking-[0.16em] uppercase">Demo — sample data</span>
        <span className="hidden sm:inline">
          Bookings, names and emails here are made up. Payments are Stripe test mode, and every
          email goes to the site owner.
        </span>
      </div>
    </>
  );
}
