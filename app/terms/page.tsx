import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, type LegalSection } from "@/components/LegalPage";
import { PRICE_PER_SEAT, SEATS_PER_SESSION } from "@/lib/data";
import { HOLD_MINUTES } from "@/lib/stripe/client";
import { formatPrice } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Terms and conditions — Ryder Restore",
  description:
    "The terms for booking a Ryder Restore sauna session: payment, changes and cancellations, refunds, and staying safe in the heat.",
};

const EMAIL = "kia-ora@ryderrestore.co.nz";

const SUMMARY = [
  "Pay in full when you book. Your seat is confirmed when you get our email with your booking reference.",
  "Cancel more than 24 hours before your session for a full refund. Inside 24 hours there is no automatic refund, but you can still move to another session with room.",
  "If we cancel a session, you get a full refund.",
  "Sauna heat is not for everyone. Check with your doctor first if you are pregnant or have a heart condition, low blood pressure or an illness.",
];

const SECTIONS: LegalSection[] = [
  {
    id: "about",
    title: "About these terms",
    body: (
      <>
        <p>
          These terms apply when you book a sauna session with Ryder Restore or use this website.
          In these terms, &ldquo;we&rdquo; and &ldquo;us&rdquo; means Ryder Restore, and
          &ldquo;you&rdquo; means the person making the booking. By booking, you agree to these
          terms.
        </p>
        <p>
          Nothing in these terms takes away the rights you have under New Zealand consumer law,
          including the Consumer Guarantees Act 1993 and the Fair Trading Act 1986.
        </p>
      </>
    ),
  },
  {
    id: "booking-and-payment",
    title: "Booking and payment",
    body: (
      <ul>
        <li>
          Each session is one hour in a shared sauna with up to {SEATS_PER_SESSION} seats. If you
          book all {SEATS_PER_SESSION} seats, the session is yours alone.
        </li>
        <li>
          Seats cost {formatPrice(PRICE_PER_SEAT)} each. Prices are in New Zealand dollars and are
          shown before you pay.
        </li>
        <li>
          You pay in full when you book, through Stripe. We hold your seats for {HOLD_MINUTES}{" "}
          minutes while you pay. If payment is not finished in that time, the seats are released.
        </li>
        <li>
          Your booking is confirmed when your payment goes through and we email you a booking
          reference. If the email does not arrive, check your junk folder, then contact us.
        </li>
        <li>
          Please give us accurate contact details. We use them to reach you if your session
          changes.
        </li>
        <li>
          You must be 18 or over to book. If you book seats for other people, you are responsible
          for making sure they know these terms and the safety information below.
        </li>
      </ul>
    ),
  },
  {
    id: "your-changes",
    title: "Changing or cancelling your booking",
    body: (
      <>
        <p>
          You can move or cancel your booking yourself on the{" "}
          <Link href="/manage">manage booking</Link> page, using your booking reference and email,
          or by signing in to <Link href="/account">my bookings</Link>.
        </p>
        <ul>
          <li>
            <strong>More than 24 hours before your session:</strong> cancel and you get a full
            refund to the card you paid with. Banks usually take 5 to 10 working days to show it.
          </li>
          <li>
            <strong>Less than 24 hours before your session:</strong> you can still cancel to free
            up the seat, but there is no automatic refund. If something serious has come up, email
            us and we will look at it, but we cannot promise a refund.
          </li>
          <li>
            <strong>Moving your booking:</strong> you can move to another session in the coming
            week at no cost, up until your session starts, as long as the new session has room
            for your seats.
          </li>
          <li>
            <strong>If you do not come:</strong> we cannot refund a session you miss without
            cancelling. If you arrive late, you can join for the rest of the hour, but we cannot
            extend the session.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "our-changes",
    title: "If we change or cancel a session",
    body: (
      <>
        <p>
          We run in rain, wind and cold. We only cancel for real safety reasons, for example
          dangerous weather, a fire ban, a problem with the sauna or a site becoming unavailable.
        </p>
        <ul>
          <li>We will contact you by email or phone as early as we can.</li>
          <li>
            If we cancel, we refund you in full within two working days, or move you to another
            session if you prefer.
          </li>
          <li>
            If we need to change the time or place of your session and the new one does not suit
            you, we will refund you in full.
          </li>
        </ul>
        <p>
          Except where New Zealand consumer law says otherwise, we are not responsible for other
          costs you have paid, such as travel or accommodation.
        </p>
      </>
    ),
  },
  {
    id: "health-and-safety",
    title: "Health and safety",
    body: (
      <>
        <p>
          The sauna runs between 85&deg;C and 95&deg;C, and many guests use a cold plunge between
          rounds. Heat and cold put real stress on the body.
        </p>
        <ul>
          <li>
            Sauna is not advised during pregnancy, or with a heart condition, low blood pressure or
            an acute illness, without medical advice. If you are unsure, talk to your doctor before
            you book.
          </li>
          <li>Do not come to a session under the influence of alcohol or drugs.</li>
          <li>Under-16s must be with a caregiver, who stays with them for the whole session.</li>
          <li>
            Arrive 10 minutes early for the fire briefing, and follow the crew&rsquo;s
            instructions.
          </li>
          <li>
            Leave the sauna whenever you need to, and tell the crew straight away if you feel
            unwell or light-headed.
          </li>
        </ul>
        <p>
          You are responsible for deciding whether sauna is right for you, and for looking after
          yourself during the session. The crew may ask anyone who is unsafe, intoxicated or
          disruptive to leave. If that happens, we will not refund the booking.
        </p>
      </>
    ),
  },
  {
    id: "at-the-session",
    title: "At the session",
    body: (
      <ul>
        <li>
          Please follow our <Link href="/#etiquette">sauna etiquette</Link>. Phones go in the
          basket by the door, and no photos of other guests.
        </li>
        <li>Bring two towels, swimwear and water. There is no bathroom on site.</li>
        <li>
          Your belongings are your responsibility. We are not liable for anything lost or damaged,
          unless it was caused by our negligence.
        </li>
      </ul>
    ),
  },
  {
    id: "website",
    title: "Your account and this website",
    body: (
      <ul>
        <li>
          You can sign in with Google or with a link sent to your email. Keep your email account
          secure, because anyone with access to it can see and change your bookings.
        </li>
        <li>
          Do not misuse the website, for example by trying to see other people&rsquo;s bookings,
          booking with automated tools, or interfering with how the site works.
        </li>
        <li>
          The text, photos and design on this website belong to Ryder Restore. Please ask before
          you copy them.
        </li>
      </ul>
    ),
  },
  {
    id: "responsibility",
    title: "Our responsibility to you",
    body: (
      <>
        <p>
          We run every session with reasonable care and skill. If something goes wrong, tell us and
          we will do our best to put it right.
        </p>
        <p>
          As far as the law allows, our total liability for any booking is limited to the price you
          paid for it. This does not limit any rights you have under the Consumer Guarantees Act
          1993 or the Fair Trading Act 1986, or any liability that cannot be excluded by law.
        </p>
        <p>
          If you book for a business, for example a team or club booking, you agree that the
          Consumer Guarantees Act 1993 does not apply to that booking.
        </p>
      </>
    ),
  },
  {
    id: "privacy",
    title: "Your privacy",
    body: (
      <p>
        Our <Link href="/privacy">privacy policy</Link> explains what personal information we
        collect when you book and how we look after it.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        We may update these terms from time to time. The date at the top of the page shows when
        they last changed. Your booking is covered by the terms that applied when you made it.
      </p>
    ),
  },
  {
    id: "law",
    title: "New Zealand law",
    body: <p>These terms are governed by New Zealand law, and New Zealand courts deal with any disputes.</p>,
  },
  {
    id: "contact",
    title: "Contact us",
    body: (
      <p>
        Questions about a booking or these terms? Email <a href={`mailto:${EMAIL}`}>{EMAIL}</a> and
        a human will write back.
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      eyebrow="Terms and conditions"
      title="The fine print,"
      titleTail="kept short."
      lede="How booking, payment, changes and refunds work, and what we ask of everyone on the bench."
      updated="2026-10-24"
      summary={SUMMARY}
      sections={SECTIONS}
    />
  );
}
