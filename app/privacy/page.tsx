import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, type LegalSection } from "@/components/LegalPage";
import { HOLD_MINUTES } from "@/lib/stripe/client";

export const metadata: Metadata = {
  title: "Privacy policy — Ryder Restore",
  description:
    "What personal information Ryder Restore collects when you book a sauna session, why, and how we look after it.",
};

const EMAIL = "kia-ora@ryderrestore.co.nz";

const SUMMARY = [
  "We collect your name, email and mobile number when you book, so we can confirm your seat and reach you if a session changes.",
  "Stripe takes your payment on its own secure page. Your card details never reach us.",
  "An AI service helps us plan sessions and draft emails. A person checks every AI-drafted email before it is sent.",
  "We do not sell your details, send marketing emails, or use advertising or tracking cookies.",
  <>
    You can ask to see, correct or delete your information at any time. Email{" "}
    <a
      href={`mailto:${EMAIL}`}
      className="whitespace-nowrap text-ember-700 underline underline-offset-4"
    >
      {EMAIL}
    </a>
    .
  </>,
];

const SECTIONS: LegalSection[] = [
  {
    id: "who-we-are",
    title: "Who we are",
    body: (
      <>
        <p>
          Ryder Restore runs community sauna sessions from a mobile wood-fired trailer at
          Ng&#257;kuru, Hamurana Reserve and Pukehina Beach. In this policy, &ldquo;we&rdquo; and
          &ldquo;us&rdquo; means Ryder Restore.
        </p>
        <p>
          This policy explains what personal information we collect through this website and at
          our sessions, what we do with it, and the choices you have. We follow the New Zealand
          Privacy Act 2020.
        </p>
      </>
    ),
  },
  {
    id: "what-we-collect",
    title: "What we collect",
    body: (
      <>
        <h3>When you book</h3>
        <ul>
          <li>Your full name, email address and mobile number.</li>
          <li>The session you booked, how many seats, and your booking reference.</li>
        </ul>

        <h3>When you pay</h3>
        <p>
          Payments are taken by Stripe on its own secure checkout page. We never see or store your
          card number. Stripe tells us whether the payment went through and gives us a payment
          reference, which we keep so we can refund you if needed.
        </p>

        <h3>When you contact us</h3>
        <p>
          If you email or message us, we keep what you send so we can reply and help with your
          booking.
        </p>

        <h3>Health information</h3>
        <p>
          We do not ask about your health. If you choose to tell us about a health condition, for
          example so the crew can keep an eye on you, we only use it for that purpose. If you put it
          in a written enquiry, the AI service described below may process it too, so please leave
          out anything you would rather tell the crew in person.
        </p>

        <h3>Technical information</h3>
        <p>
          Like most websites, our hosting provider automatically records basic technical
          information such as your IP address, browser type and the pages you request. This is
          used to keep the website running and secure.
        </p>
        <p>
          We count visits to our pages so we know which ones are useful. Our own count stores only
          the page and the time. We also use Vercel Web Analytics, which records general details
          such as the page, the site you came from, your country and your type of device. Neither
          uses cookies, and we do not use advertising trackers.
        </p>
        <p>
          To stop people guessing booking references, we count booking lookups. The count uses a
          scrambled copy of the email and IP address, which we usually delete after about a day.
        </p>
      </>
    ),
  },
  {
    id: "how-we-use-it",
    title: "How we use it",
    body: (
      <>
        <p>We use your information to:</p>
        <ul>
          <li>hold your seats, confirm your booking and email you a receipt</li>
          <li>email you when your booking is moved, cancelled or refunded</li>
          <li>
            contact you by phone or email if a session has to change, for example because of the
            weather
          </li>
          <li>let you find, move or cancel your booking yourself</li>
          <li>take payments and process refunds</li>
          <li>keep the business and tax records the law requires</li>
          <li>keep this website secure and stop misuse</li>
        </ul>
        <p>
          We do not sell or rent your information, and we do not use it for advertising. We only
          email you about your bookings. We do not add you to a mailing list.
        </p>
      </>
    ),
  },
  {
    id: "ai",
    title: "How we use AI",
    body: (
      <>
        <p>
          We use an AI service, Claude by Anthropic, to help us plan sessions and draft emails. It
          receives your first name, your session details and number of seats, and the text of
          enquiries we use it to answer.
        </p>
        <p>
          We do not send it your card details, or the email address, mobile number or booking
          reference on your booking. We also remove email addresses, phone numbers and booking
          references we detect in enquiries before the AI sees them.
        </p>
        <p>
          Under Anthropic&rsquo;s standard business terms, this information is not used to train
          its AI. A person checks every AI-drafted email before it is sent.
        </p>
      </>
    ),
  },
  {
    id: "who-can-see-it",
    title: "Who can see it",
    body: (
      <>
        <p>
          Our crew can see the names and contact numbers of the people booked on the sessions they
          run. The full booking roster is behind a staff login.
        </p>
        <p>We also use a small number of trusted companies to run the website and bookings:</p>
        <ul>
          <li>
            <strong>Supabase</strong> stores our bookings and handles staff sign-in. Its servers for our
            account are in Japan.
          </li>
          <li>
            <strong>Vercel</strong> hosts this website and counts visits to it, on servers in the
            United States and around the world.
          </li>
          <li>
            <strong>Stripe</strong> takes card payments and processes refunds. It is based in the
            United States and Ireland.
          </li>
          <li>
            <strong>Google (Gmail) or Resend</strong> sends booking emails on our behalf.
          </li>
          <li>
            <strong>Anthropic</strong> provides the AI service described above. It is based in the
            United States.
          </li>
        </ul>
        <p>
          These companies handle your information to provide their service to us, and not for
          their own marketing. Stripe also has its own privacy policy, which applies when you use
          its pages.
        </p>
        <p>
          We may also share information when the law requires it, or when it is needed to prevent
          a serious threat to someone&rsquo;s health or safety, such as calling emergency services
          if a guest becomes unwell.
        </p>
      </>
    ),
  },
  {
    id: "overseas",
    title: "Storing information overseas",
    body: (
      <p>
        Because the companies above store data outside New Zealand, mainly in Japan and the United
        States, your information may be held overseas. We chose established providers with strong
        security, and we only send them the information they need to do their job.
      </p>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    body: (
      <>
        <p>
          We only use the cookies needed to make the website work. Staff who sign
          in have a cookie that keeps them signed in until they sign out or it expires. We do not use
          advertising or analytics cookies.
        </p>
        <p>
          Stripe&rsquo;s checkout page may set its own cookies under its own policy.
        </p>
      </>
    ),
  },
  {
    id: "how-long-we-keep-it",
    title: "How long we keep it",
    body: (
      <ul>
        <li>
          <strong>Unfinished bookings:</strong> if you start a booking but do not pay, your seats
          are released after {HOLD_MINUTES} minutes and your details are deleted automatically
          soon after.
        </li>
        <li>
          <strong>Bookings and payments:</strong> we keep these for seven years, because New
          Zealand tax law requires us to keep business records for that long. After that we delete
          them.
        </li>
        <li>
          <strong>Guest sign-in accounts:</strong> guests can no longer sign in. If you did so in
          the past, we keep that account until you ask us to delete it.
        </li>
        <li>
          <strong>Emails you send us:</strong> we keep these for as long as we need them to help
          you.
        </li>
      </ul>
    ),
  },
  {
    id: "keeping-it-safe",
    title: "Keeping it safe",
    body: (
      <>
        <p>
          The website uses an encrypted connection, the booking roster is only open to signed-in
          staff, and your card details never touch our systems.
        </p>
        <p>
          If a privacy breach ever happens that is likely to cause you serious harm, we will tell
          you and the Office of the Privacy Commissioner as soon as we can, as the law requires.
        </p>
      </>
    ),
  },
  {
    id: "your-rights",
    title: "Your rights",
    body: (
      <>
        <p>You can ask us at any time to:</p>
        <ul>
          <li>give you a copy of the personal information we hold about you</li>
          <li>correct anything that is wrong</li>
          <li>
            delete your information, unless the law says we have to keep it, such as payment
            records
          </li>
        </ul>
        <p>
          Email <a href={`mailto:${EMAIL}`}>{EMAIL}</a>. It is free, and we will reply within 20
          working days, usually much sooner. We may ask you to confirm who you are first.
        </p>
        <p>
          If you are not happy with how we have handled your information, please tell us so we can
          put it right. You can also complain to the Office of the Privacy Commissioner at{" "}
          <a href="https://www.privacy.org.nz" target="_blank" rel="noreferrer">
            privacy.org.nz
          </a>
          .
        </p>
      </>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <p>
        Under-16s are welcome at sessions with a caregiver, but bookings must be made by an adult.
        We do not knowingly collect personal information online from children.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        We may update this policy from time to time. The date at the top of the page shows when it
        last changed. If we make an important change, we will make that clear on this page. Our{" "}
        <Link href="/terms">terms and conditions</Link> explain the rules for bookings.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact us",
    body: (
      <p>
        For anything about your privacy, email <a href={`mailto:${EMAIL}`}>{EMAIL}</a> and a human
        will write back.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Privacy policy"
      title="Your details,"
      titleTail="kept close."
      lede="What we collect when you book a session, why we need it, and how we look after it. Written to be read, not skimmed past."
      updated="2026-12-20"
      summary={SUMMARY}
      sections={SECTIONS}
    />
  );
}
