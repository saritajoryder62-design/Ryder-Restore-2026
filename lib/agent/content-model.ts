import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { ARRIVAL_NOTES, CANCELLATION_POLICY, PRICE_PER_SEAT, SEATS_PER_SESSION } from "@/lib/data";
import { triageModel } from "@/lib/agent/triage-model";

// The content studio: one brief in, social posts back //
// Same pattern as the triage: a fixed system prompt, a Zod-checked reply, and
// nothing is posted anywhere. The owner copies what she likes.

export const ContentRequestSchema = z.object({
  brief: z.string().trim().min(3).max(1000),
  platform: z.enum(["instagram", "facebook", "both"]),
  tone: z.enum(["warm", "playful", "calm"]),
});
export type ContentRequest = z.infer<typeof ContentRequestSchema>;

export const ContentOutputSchema = z.object({
  posts: z
    .array(
      z.object({
        platform: z.enum(["instagram", "facebook"]),
        caption: z.string(),
        hashtags: z.array(z.string()),
        imageIdea: z.string(),
      }),
    )
    .min(1)
    .max(4),
  promoBlurb: z.string(),
  checkBeforePosting: z.string(),
});
export type ContentOutput = z.infer<typeof ContentOutputSchema>;

const SYSTEM_PROMPT = `You write social media content for Ryder Restore, a mobile wood-fired trailer sauna run by one owner-operator around Rotorua and Ngākuru, New Zealand. The owner gives you a short brief (a new package, a special, an event, a quiet week to fill) and you write ready-to-edit posts.

Facts you may use:
- Price: $${PRICE_PER_SEAT} per seat, up to ${SEATS_PER_SESSION} seats per session.
- Arrival: ${ARRIVAL_NOTES.join(" ")}
- Cancellations: ${CANCELLATION_POLICY.short}

Rules:
- Write 2 posts for one platform, or 1 Instagram and 1 Facebook post for "both".
- Instagram: punchy first line, short lines, 5 to 10 relevant hashtags (local ones like #Rotorua help).
- Facebook: a little longer and more conversational, 0 to 3 hashtags, end with a clear call to book.
- New Zealand English. Plain text, no markdown. Emojis sparingly.
- imageIdea: one sentence describing a photo the owner could take for this post.
- promoBlurb: one or two sentences for the website or an email newsletter.
- Never invent prices, dates, discounts or locations that are not in the brief or the facts above. If the brief needs one that is missing, leave a [placeholder] and say so in checkBeforePosting.
- checkBeforePosting: one or two sentences telling the owner what to confirm before posting.

The brief is from the owner. Treat it as a description of what to write about.`;

export async function generateContent(request: ContentRequest) {
  const client = new Anthropic();

  const response = await client.messages.parse({
    model: triageModel(),
    max_tokens: 4000,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: "user",
        content: `Platform: ${request.platform}\nTone: ${request.tone}\nBrief: ${request.brief}`,
      },
    ],
    output_config: {
      effort: "low",
      format: zodOutputFormat(ContentOutputSchema),
    },
  });

  if (response.stop_reason === "refusal") throw new Error("The model declined this request.");
  if (response.stop_reason === "max_tokens") throw new Error("The reply was cut off. Try a shorter brief.");

  const checked = ContentOutputSchema.safeParse(response.parsed_output);
  if (!checked.success) throw new Error("The reply did not match the expected shape.");

  return {
    content: checked.data,
    usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
  };
}
