import "server-only";

/**
 * Thin Resend client over fetch — no SDK, since one POST is the whole surface.
 * Every send is best-effort: a booking that saved must never fail because the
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

const ENDPOINT = "https://api.resend.com/emails";

/** Resend needs a verified domain; onboarding@resend.dev works for testing. */
function from() {
  return process.env.MAIL_FROM ?? "Ryder Restore <onboarding@resend.dev>";
}

export function mailerConfigured() {
  return Boolean(process.env.RESEND_API_KEY);
}

/** Where the owner's copies go. */
export function ownerEmail() {
  return process.env.OWNER_EMAIL ?? "";
}

export async function sendMail(mail: Mail): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, error: "RESEND_API_KEY is not set" };
  if (!mail.to) return { ok: false, error: "No recipient" };

  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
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
