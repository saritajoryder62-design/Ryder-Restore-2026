import "server-only";
import {
  ARRIVAL_NOTES,
  PRICE_PER_SEAT,
  type Booking,
  type SaunaLocation,
  type Session,
} from "@/lib/data";
import { endTime, formatDate, formatPrice, formatTime } from "@/lib/utils";

/**
 * Email templates, in the site's palette. Tables and inline styles throughout —
 * Outlook and Gmail still ignore most of a stylesheet, so nothing here relies
 * on flexbox, grid or custom properties. Display fonts are not web-safe, so the
 * headings fall back to the same neutral stack everywhere rather than looking
 * broken in half the clients.
 */

const INK = "#0f0c0a";
const BONE = "#f7f2ec";
const LINEN = "#efe7dc";
const CLAY = "#e1d4c3";
const STONE = "#6b5f55";
const EMBER = "#a9481a";
const MIST = "#b9ac9e";
const MIST_DIM = "#9a8d80";

const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";

export interface BookingEmailContext {
  booking: Booking;
  session: Session;
  location: SaunaLocation;
}

export interface RescheduleEmailContext extends BookingEmailContext {
  previous: { session: Session; location: SaunaLocation };
}

function escape(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

function manageUrl(booking: Booking) {
  const params = new URLSearchParams({ reference: booking.reference, email: booking.email });
  return `${siteUrl()}/manage?${params.toString()}`;
}

function when(session: Session) {
  return `${formatDate(session.date, { long: true })}, ${formatTime(session.start)} – ${endTime(session.start)}`;
}

/** Label/value rows, rendered as a table so the columns hold up in Outlook. */
function detailRows(rows: [string, string][]) {
  return rows
    .map(
      ([label, value]) => `
        <tr>
          <td style="padding:11px 0;border-bottom:1px solid ${CLAY};font-family:${SANS};font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:${STONE};white-space:nowrap;vertical-align:top;">${escape(label)}</td>
          <td style="padding:11px 0 11px 24px;border-bottom:1px solid ${CLAY};font-family:${SANS};font-size:15px;color:${INK};vertical-align:top;">${escape(value)}</td>
        </tr>`,
    )
    .join("");
}

function button(href: string, label: string) {
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:36px auto 0;">
      <tr>
        <td style="border-radius:999px;background:${EMBER};">
          <a href="${href}" style="display:inline-block;padding:15px 34px;font-family:${SANS};font-size:14px;font-weight:500;color:${BONE};text-decoration:none;border-radius:999px;">${escape(label)}</a>
        </td>
      </tr>
    </table>`;
}

/** "Before you arrive" list — same wording as the confirmation screen. */
function checklist(title: string, items: string[]) {
  const rows = items
    .map(
      (item) => `
        <tr>
          <td style="padding:7px 12px 7px 0;font-family:${SANS};font-size:14px;line-height:1.5;color:${EMBER};vertical-align:top;">&bull;</td>
          <td style="padding:7px 0;font-family:${SANS};font-size:14px;line-height:1.6;color:${INK};">${escape(item)}</td>
        </tr>`,
    )
    .join("");

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:32px 0 0;background:${LINEN};border:1px solid ${CLAY};border-radius:16px;">
      <tr>
        <td style="padding:24px 26px;">
          <p style="margin:0 0 10px;font-family:${SANS};font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:${STONE};">${escape(title)}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>
        </td>
      </tr>
    </table>`;
}

interface ShellOptions {
  eyebrow: string;
  heading: string;
  lede: string;
  reference?: string;
  rows: [string, string][];
  cta?: { href: string; label: string };
  note?: string;
  notes?: string[];
  preheader: string;
}

function shell({ eyebrow, heading, lede, reference, rows, cta, note, notes, preheader }: ShellOptions) {
  return `<!doctype html>
<html lang="en-NZ">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escape(heading)}</title>
</head>
<body style="margin:0;padding:0;background:${LINEN};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${LINEN};padding:32px 16px;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:${BONE};border:1px solid ${CLAY};border-radius:24px;overflow:hidden;">

        <tr>
          <td style="background:${INK};padding:44px 40px;">
            <p style="margin:0;font-family:${SANS};font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:${CLAY};">${escape(eyebrow)}</p>
            <h1 style="margin:20px 0 0;font-family:${SANS};font-size:30px;line-height:1.15;font-weight:300;letter-spacing:-0.02em;color:${BONE};">${escape(heading)}</h1>
            <p style="margin:18px 0 0;font-family:${SANS};font-size:15px;line-height:1.6;color:${MIST};">${escape(lede)}</p>
          </td>
        </tr>

        ${
          reference
            ? `<tr>
          <td align="center" style="padding:36px 40px 0;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td style="border:1px solid ${EMBER};border-radius:999px;padding:12px 28px;font-family:${SANS};font-size:18px;letter-spacing:0.16em;color:${INK};">${escape(reference)}</td>
              </tr>
            </table>
          </td>
        </tr>`
            : ""
        }

        <tr>
          <td style="padding:${reference ? "32px" : "40px"} 40px 8px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              ${detailRows(rows)}
            </table>
            ${notes?.length ? checklist("Before you arrive", notes) : ""}
            ${cta ? button(cta.href, cta.label) : ""}
            ${
              note
                ? `<p style="margin:32px 0 0;font-family:${SANS};font-size:13px;line-height:1.7;color:${STONE};">${escape(note)}</p>`
                : ""
            }
          </td>
        </tr>

        <tr>
          <td style="padding:36px 40px 40px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr><td style="border-top:1px solid ${CLAY};padding-top:24px;">
                <p style="margin:0;font-family:${SANS};font-size:13px;line-height:1.7;color:${STONE};">
                  Ryder Restore — mobile wood-fired sauna, Aotearoa.<br>
                  <a href="${siteUrl()}" style="color:${EMBER};text-decoration:none;">${escape(siteUrl().replace(/^https?:\/\//, ""))}</a>
                </p>
              </td></tr>
            </table>
          </td>
        </tr>

      </table>
      <p style="margin:22px 0 0;font-family:${SANS};font-size:11px;color:${MIST_DIM};">Bring a towel. Leave the phone in the car.</p>
    </td>
  </tr>
</table>
</body>
</html>`;
}

function plain(lines: string[]) {
  return lines.filter((line) => line !== null && line !== undefined).join("\n");
}

function baseRows({ booking, session, location }: BookingEmailContext): [string, string][] {
  return [
    ["Location", location.name],
    ["Meet point", location.meetPoint],
    ["When", when(session)],
    ["Seats", String(booking.seats)],
    ["Total", formatPrice(booking.seats * PRICE_PER_SEAT)],
  ];
}

export interface Email {
  subject: string;
  html: string;
  text: string;
}

// ------------------------------------------------------------------- guest

export function guestConfirmation(context: BookingEmailContext): Email {
  const { booking, session, location } = context;
  const url = manageUrl(booking);

  return {
    subject: `You're booked — ${location.name}, ${formatDate(session.date)} ${formatTime(session.start)}`,
    html: shell({
      preheader: `Reference ${booking.reference}. ${when(session)} at ${location.name}.`,
      eyebrow: "Booking confirmed",
      heading: `You're on the bench, ${booking.name.split(" ")[0]}.`,
      lede: "Eight seats, one hour, one fire. Show this reference when you arrive.",
      reference: booking.reference,
      rows: baseRows(context),
      notes: ARRIVAL_NOTES,
      cta: { href: url, label: "Reschedule or cancel" },
      note: "Plans change — you can move or cancel this booking yourself up until the session runs.",
    }),
    text: plain([
      `You're on the bench, ${booking.name.split(" ")[0]}.`,
      "",
      `Reference: ${booking.reference}`,
      `Location:  ${location.name}`,
      `Meet point: ${location.meetPoint}`,
      `When:      ${when(session)}`,
      `Seats:     ${booking.seats}`,
      `Total:     ${formatPrice(booking.seats * PRICE_PER_SEAT)}`,
      "",
      "Before you arrive:",
      ...ARRIVAL_NOTES.map((note) => `  - ${note}`),
      "",
      `Reschedule or cancel: ${url}`,
    ]),
  };
}

/**
 * `byUs` is a cancellation made from the admin dashboard rather than by the
 * guest, so the wording owns it and the refund was the owner's call, not the
 * 24-hour rule.
 */
export function guestCancellation(
  context: BookingEmailContext,
  refunded = false,
  byUs = false,
): Email {
  const { booking, session, location } = context;
  const heading = byUs ? "We have cancelled your booking." : "That seat is released.";

  return {
    subject: `Booking cancelled — ${booking.reference}`,
    html: shell({
      preheader: `Your seat at ${location.name} on ${formatDate(session.date)} has been released.`,
      eyebrow: "Booking cancelled",
      heading,
      lede: byUs
        ? "Sorry for the change of plans. We hope to see you by the fire another time."
        : "No hard feelings — the fire will be lit again soon.",
      reference: booking.reference,
      rows: baseRows(context),
      cta: { href: `${siteUrl()}/book`, label: "Book another session" },
      note: refunded
        ? "Your payment has been refunded in full. It usually lands back on your card within five to ten working days."
        : byUs
          ? "Reply to this email if you have any questions about your payment."
          : "This booking was cancelled inside 24 hours of the session, so the payment has not been refunded automatically. Reply to this email if you would like us to take another look.",
    }),
    text: plain([
      heading,
      "",
      `Cancelled booking: ${booking.reference}`,
      `Was: ${location.name}, ${when(session)}`,
      refunded
        ? "Refunded in full — allow five to ten working days."
        : byUs
          ? "Reply to this email with any questions about your payment."
          : "Cancelled inside 24 hours, so no automatic refund.",
      "",
      `Book again: ${siteUrl()}/book`,
    ]),
  };
}

export function guestReschedule(context: RescheduleEmailContext): Email {
  const { booking, session, location, previous } = context;
  const url = manageUrl(booking);

  return {
    subject: `Moved — ${location.name}, ${formatDate(session.date)} ${formatTime(session.start)}`,
    html: shell({
      preheader: `Your booking now runs ${when(session)} at ${location.name}.`,
      eyebrow: "Booking moved",
      heading: "New hour, same fire.",
      lede: "Your seats have been moved. The reference stays the same.",
      reference: booking.reference,
      rows: [
        ...baseRows(context),
        ["Previously", `${previous.location.name}, ${when(previous.session)}`],
      ],
      cta: { href: url, label: "Reschedule or cancel" },
      note: "Show the same reference when you arrive.",
    }),
    text: plain([
      "New hour, same fire.",
      "",
      `Reference: ${booking.reference}`,
      `Now:  ${location.name}, ${when(session)}`,
      `Was:  ${previous.location.name}, ${when(previous.session)}`,
      "",
      `Manage this booking: ${url}`,
    ]),
  };
}

// ------------------------------------------------------------------- owner

function ownerRows(context: BookingEmailContext): [string, string][] {
  const { booking } = context;
  return [
    ...baseRows(context),
    ["Name", booking.name],
    ["Email", booking.email],
    ["Phone", booking.phone],
    ["Reference", booking.reference],
  ];
}

export function ownerNewBooking(context: BookingEmailContext): Email {
  const { booking, session, location } = context;

  return {
    subject: `New booking · ${booking.seats} seat${booking.seats === 1 ? "" : "s"} · ${location.name} ${formatDate(session.date)}`,
    html: shell({
      preheader: `${booking.name} booked ${booking.seats} seat(s) at ${location.name}.`,
      eyebrow: "New booking",
      heading: `${booking.seats} seat${booking.seats === 1 ? "" : "s"} taken.`,
      lede: `${booking.name} is coming to ${location.name}.`,
      rows: ownerRows(context),
      cta: { href: `${siteUrl()}/admin`, label: "Open the dashboard" },
    }),
    text: plain([
      `New booking: ${booking.reference}`,
      `${booking.name} · ${booking.email} · ${booking.phone}`,
      `${booking.seats} seat(s) — ${location.name}, ${when(session)}`,
    ]),
  };
}

export function ownerCancellation(context: BookingEmailContext, refunded = false): Email {
  const { booking, session, location } = context;

  return {
    subject: `Cancelled · ${booking.seats} seat${booking.seats === 1 ? "" : "s"} · ${location.name} ${formatDate(session.date)}`,
    html: shell({
      preheader: `${booking.name} cancelled ${booking.seats} seat(s).`,
      eyebrow: "Booking cancelled",
      heading: `${booking.seats} seat${booking.seats === 1 ? "" : "s"} back on the bench.`,
      lede: `${booking.name} cancelled. The seats are open again.`,
      rows: [
        ...ownerRows(context),
        ["Refund", refunded ? "Refunded automatically (over 24h notice)" : "Not refunded — inside 24 hours, your call"],
      ],
      cta: { href: `${siteUrl()}/admin`, label: "Open the dashboard" },
    }),
    text: plain([
      `Cancelled: ${booking.reference}`,
      `${booking.name} · ${booking.email} · ${booking.phone}`,
      `${booking.seats} seat(s) — ${location.name}, ${when(session)}`,
    ]),
  };
}

export function ownerReschedule(context: RescheduleEmailContext): Email {
  const { booking, session, location, previous } = context;

  return {
    subject: `Moved · ${booking.name} · ${location.name} ${formatDate(session.date)}`,
    html: shell({
      preheader: `${booking.name} moved to ${when(session)}.`,
      eyebrow: "Booking moved",
      heading: `${booking.name} changed slot.`,
      lede: `${booking.seats} seat${booking.seats === 1 ? "" : "s"} moved to a new session.`,
      rows: [
        ...ownerRows(context),
        ["Previously", `${previous.location.name}, ${when(previous.session)}`],
      ],
      cta: { href: `${siteUrl()}/admin`, label: "Open the dashboard" },
    }),
    text: plain([
      `Moved: ${booking.reference}`,
      `${booking.name} · ${booking.email} · ${booking.phone}`,
      `Now: ${location.name}, ${when(session)}`,
      `Was: ${previous.location.name}, ${when(previous.session)}`,
    ]),
  };
}

/** Guest sign-in. The link is single-use and Supabase expires it after an hour. */
export function signInEmail(link: string): Email {
  return {
    subject: "Your Ryder Restore sign-in link",
    html: shell({
      preheader: "Tap to see your sauna bookings. The link works once, within the hour.",
      eyebrow: "My bookings",
      heading: "Here's your way in.",
      lede: "Tap the button to see your upcoming sessions, move a booking or cancel one.",
      rows: [],
      cta: { href: link, label: "Sign in" },
      note: "This link works once and expires after an hour. If you did not ask for it, ignore this email and nothing changes.",
    }),
    text: plain([
      "Here's your way in.",
      "",
      "Open this link to see your Ryder Restore bookings:",
      link,
      "",
      "It works once and expires after an hour. If you did not ask for it, ignore this email.",
    ]),
  };
}
