// What the AI is allowed to see of a guest //
// The triage prompt gets a first name and the message with contact details and
// booking references taken out. Pure text functions: no model, no database.

const EMAIL = /[^\s@<>()[\]",;:]+@[^\s@<>()[\]",;:]+\.[\p{L}]{2,}/gu;
/** New Zealand style (021 ..., 07 ..., 0800 ...) or international (+64 ...). */
const PHONE = /(?<![\p{L}\p{N}$.-])(?:\+|\(?0)[\d ().\t-]{6,}\d/gu;
/** "03-12-2026" starts with a zero too, but it is a date. */
const DATE = /^\d{1,2}[-. ]\d{1,2}[-. ]20\d{2}\b/;
const REFERENCE = /\bRR-?[0-9A-Z]{5,10}\b/gi;
const TITLE = /^(?:mrs?|ms|miss|mx|dr)\.?\s+/i;

/** The text with emails, phone numbers and booking references replaced by a short note. */
export function hideContactDetails(text: string): string {
  return text
    .replace(EMAIL, "[email removed]")
    .replace(REFERENCE, "[booking reference removed]")
    .replace(PHONE, (match) => {
      const digits = match.replace(/\D/g, "").length;
      return digits < 8 || DATE.test(match) ? match : "[phone number removed]";
    });
}

/** "Mary-Jane Smith" -> "Mary-Jane". "there" when the name field holds no usable name. */
export function firstName(name: string): string {
  const first = hideContactDetails(name).trim().replace(TITLE, "").split(/\s+/)[0];
  return first && !first.startsWith("[") ? first.slice(0, 40) : "there";
}
