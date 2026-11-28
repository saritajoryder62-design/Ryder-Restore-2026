import "server-only";
import type { Mail } from "@/lib/email/mailer";

// Turns an approved plain-text draft into the mail that goes out //
// Same palette as lib/email/templates.ts, kept apart so nothing here can
// disturb the booking confirmation emails.

const INK = "#0f0c0a";
const BONE = "#f7f2ec";
const LINEN = "#efe7dc";
const CLAY = "#e1d4c3";
const STONE = "#6b5f55";
const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function draftEmail(subject: string, body: string): Pick<Mail, "subject" | "html" | "text"> {
  // Blank line = new paragraph, single newline = line break. Escaped first, so
  // nothing typed into the draft can become markup.
  const paragraphs = body
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map(
      (paragraph) =>
        `<p style="margin:0 0 18px;font-family:${SANS};font-size:15px;line-height:1.65;color:${INK};">${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`,
    )
    .join("");

  const html = `<!doctype html>
<html lang="en-NZ">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${LINEN};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${LINEN};">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:${BONE};border:1px solid ${CLAY};border-radius:20px;">
        <tr>
          <td style="padding:36px 36px 20px;">${paragraphs}</td>
        </tr>
        <tr>
          <td style="padding:18px 36px 28px;border-top:1px solid ${CLAY};font-family:${SANS};font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:${STONE};">Ryder Restore · Mobile wood-fired sauna</td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  return { subject, html, text: body };
}
