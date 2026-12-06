import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { demoRecipient } from "@/lib/demo";

/**
 * Outbound mail.
 *
 * SMTP is the default: a Gmail app password sends to real customers without
 * owning a domain, which Resend's shared sender cannot do — it only delivers to
 * the Resend account holder. Resend stays as a fallback for when a domain is
 * verified later; set RESEND_API_KEY and leave SMTP_USER unset to use it.
 *
 * Every send is best-effort. A booking that saved must never fail because the
 * mail provider had a bad minute, so callers get a result, not an exception.
 */

export interface SendResult {
  ok: boolean;
  id?: string;
  error?: string;
}

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}

function smtpConfigured() {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

/**
 * Gmail rewrites From to the authenticated account anyway, so the display name
 * is the only part worth setting when MAIL_FROM does not carry an address.
 */
function from() {
  const configured = process.env.MAIL_FROM;
  if (configured) return configured;
  const user = process.env.SMTP_USER;
  return user ? `Ryder Restore <${user}>` : "Ryder Restore <onboarding@resend.dev>";
}

export function mailerConfigured() {
  return smtpConfigured() || Boolean(process.env.RESEND_API_KEY);
}

/** Where the owner's copies go. */
export function ownerEmail() {
  return process.env.OWNER_EMAIL ?? "";
}

/** Reused across sends; nodemailer pools the connection itself. */
let transporter: Transporter | null = null;

function smtpTransport() {
  if (transporter) return transporter;

  const port = Number(process.env.SMTP_PORT ?? 465);

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST ?? "smtp.gmail.com",
    port,
    // 465 is implicit TLS; 587 starts plain and upgrades with STARTTLS.
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });

  return transporter;
}

async function sendOverSmtp(mail: Mail): Promise<SendResult> {
  try {
    const info = await smtpTransport().sendMail({
      from: from(),
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      ...(mail.replyTo ? { replyTo: mail.replyTo } : {}),
    });
    return { ok: true, id: info.messageId };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
  }
}

async function sendOverResend(mail: Mail): Promise<SendResult> {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: from(),
        to: [mail.to],
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
      }),
    });

    const body = await response.json().catch(() => null);

    if (!response.ok) {
      return { ok: false, error: body?.message ?? `Resend returned ${response.status}` };
    }
    return { ok: true, id: body?.id };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
  }
}

export async function sendMail(original: Mail): Promise<SendResult> {
  if (!original.to) return { ok: false, error: "No recipient" };

  // Demo deployment: every mail goes to the owner instead (lib/demo.ts).
  const mail = demoRecipient(original);
  if (!mail) return { ok: false, error: "Demo mode needs OWNER_EMAIL set: nothing was sent." };

  if (smtpConfigured()) return sendOverSmtp(mail);
  if (process.env.RESEND_API_KEY) return sendOverResend(mail);

  return { ok: false, error: "No mail transport configured (set SMTP_USER and SMTP_PASS)" };
}
