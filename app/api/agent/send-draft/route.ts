import { adminUserId, unauthorized } from "@/lib/agent/auth";
import { draftEmail } from "@/lib/agent/email";
import { SendDraftSchema } from "@/lib/agent/schemas";
import { mailerConfigured, ownerEmail, sendMail } from "@/lib/email/mailer";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";

// POST /api/agent/send-draft — the admin approved a draft: send it //
// A person clicking the button is the whole point, so the cron secret is not
// accepted here. Nothing automated can send customer email.

export const maxDuration = 30;

function fail(status: number, error: string) {
  return Response.json({ ok: false, error }, { status });
}

export async function POST(request: Request) {
  // The admin's id goes on the draft as approved_by, so it is clear who sent it.
  const approvedBy = await adminUserId();
  if (!approvedBy) return unauthorized();

  const body = SendDraftSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return fail(400, body.error.issues[0]?.message ?? "Invalid request body.");
  }
  const { draftId, subject, body: text } = body.data;

  if (!adminConfigured()) return fail(503, "SUPABASE_SERVICE_ROLE_KEY is not set on the server.");
  if (!mailerConfigured()) return fail(503, "No mail transport is configured (RESEND_API_KEY).");

  const admin = createAdminClient();

  // The model's original text, to record whether the admin changed it. Read
  // only: the claim below is still the one step that decides who sends it.
  const { data: original, error: readError } = await admin
    .from("email_drafts")
    .select("ai_subject, ai_body")
    .eq("id", draftId)
    .maybeSingle();
  if (readError) {
    console.error("[agent] could not read draft", draftId, readError.message);
    return fail(500, "Could not read that draft. Nothing was sent.");
  }
  const edited =
    original?.ai_subject != null &&
    original?.ai_body != null &&
    (original.ai_subject !== subject || original.ai_body !== text);

  // Claim the draft: pending -> sent in one statement. A second click, or a
  // second tab, finds no pending row and stops here, so nobody gets it twice.
  const { data: claimed, error: claimError } = await admin
    .from("email_drafts")
    .update({
      status: "sent",
      sent_at: new Date().toISOString(),
      draft_subject: subject,
      draft_body: text,
      approved_by: approvedBy,
      edited,
    })
    .eq("id", draftId)
    .eq("status", "pending")
    .select("id, customer_email, is_synthetic")
    .maybeSingle();

  if (claimError) {
    console.error("[agent] could not claim draft", draftId, claimError.message);
    return fail(500, "Could not update that draft. Nothing was sent.");
  }
  if (!claimed) return fail(409, "That draft has already been sent or dismissed.");

  // Synthetic drafts are addressed to a made-up customer, so they go to the
  // owner's inbox instead and say so in the subject.
  const synthetic = claimed.is_synthetic === true;
  const to = synthetic ? ownerEmail() : (claimed.customer_email as string);
  const mail = draftEmail(synthetic ? `[Synthetic test] ${subject}` : subject, text);

  const sent = to
    ? await sendMail({ to, ...mail, replyTo: ownerEmail() || undefined })
    : { ok: false, error: "OWNER_EMAIL is not set, so there is no test inbox to send to." };

  if (!sent.ok) {
    // Put it back in the queue with the admin's edits kept, ready to retry.
    const { error: revertError } = await admin
      .from("email_drafts")
      .update({ status: "pending", sent_at: null })
      .eq("id", draftId);
    if (revertError) console.error("[agent] could not revert draft", draftId, revertError.message);

    console.error("[agent] draft send failed:", sent.error);
    return fail(502, `The email did not send: ${sent.error ?? "unknown error"}`);
  }

  return Response.json({ ok: true, sentTo: to, synthetic });
}
