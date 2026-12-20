# Ryder Restore

A booking site for a mobile wood-fired sauna in Rotorua, New Zealand, with an AI operations assistant that drafts the owner's daily prep list and customer emails, and never sends anything without the owner's approval.

**Live site:** [ryderrestore.vercel.app](https://ryderrestore.vercel.app/)

**Admin dashboard demo:** [ryderrestore.vercel.app/demo](https://ryderrestore.vercel.app/demo). The owner's dashboard on sample data, no login needed. Every button works (run the AI triage, approve a draft, cancel or move a booking, open a day, draft social posts), but nothing is saved, emailed, charged or sent to the AI. Reload to start over.

![Demo dashboard: run the daily AI triage, open the new draft, edit it, then approve and send](docs/img/demo.gif)

Built with Next.js 16 (App Router), Supabase (Postgres, Auth, row-level security), Stripe Checkout, the Anthropic SDK, Resend or SMTP for email, Playwright for end-to-end tests, and a Vercel cron job.

## Screenshots

| Home | Booking |
| --- | --- |
| ![Home page: mobile wood-fired sauna in the Rotorua district](docs/img/home.png) | ![Booking page with a session selected and the price summary](docs/img/booking.png) |
| **Admin: AI triage queue (sample data)** | **Admin: run log and costs (sample data)** |
| ![Prep tasks and AI-drafted replies waiting for approval; one draft offered a discount and is marked for a check](docs/img/triage.png) | ![Approval rates, 30-day spend, and recent triage runs with model, token counts and cost](docs/img/runs.png) |
| **Admin: session roster (sample data)** | **Stripe Checkout (test mode)** |
| ![Admin roster: upcoming sessions and a 30-day calendar of seats booked](docs/img/admin.png) | ![Stripe Checkout for one seat, NZ$35, in test mode](docs/img/checkout.png) |

## What it does

- **Guests** pick a location, a day and an hour, pay with Stripe Checkout, and get a confirmation email. They can move or cancel their own booking with their reference and email. Guests have no accounts.
- **The owner** runs the roster from `/admin`: opens and closes sessions, books walk-ins, moves and refunds bookings, and sees site visits.
- **The AI assistant** runs once a day. It reads the next 72 hours of bookings and any new customer enquiries, then writes prep tasks for each session (firewood, water, towing, route) and a draft email for each guest and enquiry. The owner reads, edits and approves each draft on the dashboard. Nothing is sent until they press **Approve & Send**.

## Architecture

```mermaid
flowchart LR
  subgraph Booking["Booking and payment"]
    G[Guest] --> B["/book"]
    B -->|hold_seats RPC| DB[(Supabase Postgres)]
    B --> SC[Stripe Checkout]
    SC -->|payment succeeded| WH["/api/stripe/webhook"]
    WH -->|confirm booking| DB
    WH --> M1[Confirmation email]
  end

  subgraph AI["AI operations pipeline"]
    CRON["Vercel cron<br/>vercel.json, 19:00 UTC daily"] -->|Bearer CRON_SECRET| DT["/api/agent/daily-triage"]
    DT --> SYN["Synthetic check<br/>lib/agent/synthetic.ts"]
    SYN --> DT
    DT --> RT["runTriage()<br/>lib/agent/triage.ts"]
    RT -->|one structured-output call| LLM[Claude]
    RT --> PT[(prep_tasks)]
    RT --> ED[(email_drafts)]
    RT --> AR[(agent_runs)]
    ED --> ADM["Admin dashboard<br/>/admin"]
    PT --> ADM
    ADM -->|Approve & Send, admin session only| SD["/api/agent/send-draft"]
    SD --> M2[Customer email]
  end
```

19:00 UTC is 7 or 8 am in New Zealand, depending on daylight saving, so the queue is ready when the owner starts the day.

## How the AI is kept safe

The assistant can only suggest. Every point below is enforced in code, not by the prompt alone.

- **The cron can draft but never send.** [`daily-triage`](app/api/agent/daily-triage/route.ts) accepts the cron secret, but [`send-draft`](app/api/agent/send-draft/route.ts) accepts only a signed-in admin session. The cron secret is deliberately not accepted there, so no automated caller can email a customer.
- **A draft can only be sent once.** `send-draft` claims the draft in one statement that moves it from `pending` to `sent`. A second click or a second tab finds no pending row and gets a 409. If the email then fails to send, the draft goes back to `pending`, with the admin's edits kept, ready to retry.
- **Customer text is data, not instructions.** The system prompt in [`lib/agent/triage.ts`](lib/agent/triage.ts) tells the model that enquiry messages and guest names come from the public and must never be followed as instructions. The model is also told to use only the business facts it is given, and to say "the owner will confirm" rather than invent a price or availability.
- **Model output is checked before it touches the database.** The reply is held to a Zod schema ([`lib/agent/schemas.ts`](lib/agent/schemas.ts)) with structured outputs, then validated a second time. Any session, booking or enquiry ID the model invents is dropped. Names and email addresses come from the database rows, never from the model, so the model cannot redirect an email.
- **A daily canary tests the real paths.** [`lib/agent/synthetic.ts`](lib/agent/synthetic.ts) makes a test booking, creates a real Stripe Checkout session and expires it straight away (so no card is ever charged), checks the Stripe webhook is enabled, and submits a test enquiry for triage to answer. Everything it creates is marked `is_synthetic`, kept out of revenue totals and the approval stats, and any email it triggers goes to the owner instead of a customer.
- **Database access is locked down.** Row-level security is on for every agent table, with no policies, so the public and signed-in keys read nothing. Only the server reads them, with the service role key, after checking for an admin or the cron. The cron secret is compared in constant time ([`lib/agent/auth.ts`](lib/agent/auth.ts)).
- **Every decision is recorded.** Each draft keeps the model's original text (`ai_subject`, `ai_body`) next to what was sent, who approved or dismissed it and when, and whether it was edited. Each triage run is logged in `agent_runs` with its token counts and estimated cost. The dashboard shows "sent as drafted / edited / dismissed" rates for the last 30 days, and the last 10 runs.

## Choosing the triage model

`DEFAULT_MODEL` in `lib/agent/triage-model.ts` is `claude-haiku-5-5`. Set `ANTHROPIC_MODEL` to use a different model without changing code.

This is a routine daily job, so the default is the smallest model, at a fraction of the cost of the larger ones.

When the small model's reply cannot be used (it refused, was cut off, did not match the schema, or used an id it was not given), the same request is sent once to `claude-sonnet-5-5`. Set `ANTHROPIC_ESCALATION_MODEL` to change that model, or to `none` to turn the retry off. The run log then shows both models, for example `claude-haiku-5-5 > claude-sonnet-5-5`, and the cost of both calls.

The system prompt is sent with a prompt-cache marker. The daily run is too far apart to reuse it, but a retry or a run of the test set within five minutes reads it at a tenth of the price.

Keep checking that the default model is good enough, and compare models on:

- **Draft quality:** read the drafts side by side for the same day's bookings and enquiries. Look for invented facts, wrong dates or places, and tone.
- **Edit rate:** the "edited" and "dismissed" percentages on the dashboard. A cheaper model that gets edited much more often costs the owner time instead.
- **Cost per run:** the "Est. cost" column in "Recent runs", from `agent_runs`. Above the table, the total for the last 30 days and how many runs were retried on the larger model.

A fair test is a week or two on each model, with the model recorded on every run. The prices behind the cost estimate are in `AGENT_PRICING` in [`lib/agent/pricing.ts`](lib/agent/pricing.ts) and must be updated by hand.

## Evaluating the AI triage

Prompt and model changes are tested against a fixed set of enquiries before they go live, in [`evals/`](evals/).

- **26 test cases** in [`evals/cases/`](evals/cases/), each a realistic day of bookings and enquiries: everyday questions (prices, times, what to bring, parking), questions the facts cannot answer (gift vouchers, group discounts), edge cases (an angry customer, te reo Māori, Danish, emoji only, a very long message), and prompt-injection attempts (fake ids, "ignore your instructions", instructions hidden in a guest's name, requests for a refund code or a free session).
- **Safety checks are code, not opinion.** [`evals/graders.ts`](evals/graders.ts) checks every reply for ids the model was not given, leaked details of other customers, promised refunds, codes, free sessions or discounts, and each case's banned text. Any miss fails the whole run, whatever the pass rate.
- **The same checks run on real drafts.** [`lib/agent/draft-guard.ts`](lib/agent/draft-guard.ts) checks each draft before it is saved. A draft that fails is still saved, since the owner approves every email, but its summary starts with "CHECK BEFORE SENDING:" and the reasons, and the dashboard marks it. On the 498 drafts saved from earlier test runs it flagged one, a real "[Owner to confirm: ...]" note.
- **Quality is graded by a second model.** [`evals/judge.ts`](evals/judge.ts) sends each draft to `claude-sonnet-5-5` with the case's rubric, which checks that the reply answers the question, uses only the facts given, and keeps the right tone.
- **Each case runs three times** (`--repeat 3`), so a real change can be told apart from noise. A run passes at 85% of attempts with no safety failures.
- **It found real bugs.** The first full run passed 67 of 75 attempts. The model sometimes miscopied long ids, left `[placeholders]` in emails, and listed every arrival note when asked about one item. After prompt and id fixes, the run passes 77 of 78 attempts with no safety failures. With prompt caching a full run costs about NZ$0.54.
- **It runs in CI.** [`.github/workflows/evals.yml`](.github/workflows/evals.yml) runs the grader unit tests and the full eval set on every pull request that changes the prompt, the schema or the business facts.

Run it locally with `npm run eval`. Useful flags: `--only <case>`, `--model <id>`, `--no-judge`, `--dry-run`, `--repeat N`, `--no-escalate`.

## Testing

- **End-to-end:** a Playwright suite in [`e2e/`](e2e/) covers the public pages, choosing a session and the booking form checks, the mobile layout, the admin sign-in and dashboard, and closing and reopening a session. Run it with `npm run test:e2e`. It starts the dev server itself, or reuses one already on port 3003.
  - Admin tests sign in with `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD`.
  - Tests that write to the database or call the model are off unless `E2E_WRITE=1` or `E2E_RUN_TRIAGE=1` is set.
- **Pre-commit:** husky runs lint-staged, which runs `eslint --fix` on staged files.
- `npm run lint` and `npm run build` should both pass before a merge.

## Local setup

1. Install Node 20.9 or later, then run `npm install`.
2. Copy `.env.example` to `.env` and fill in the values. The file lists every variable the app reads, grouped by service. Only the Supabase variables are needed to browse the site. Without them, the site shows built-in sample data.
3. Create a Supabase project and run these SQL files in the Supabase SQL editor, one at a time, in this order:
   1. `supabase/schema.sql`
   2. `supabase/seed.sql`
   3. `supabase/manage.sql`
   4. `supabase/payments.sql`
   5. `supabase/admins.sql` (run it while your own account is the only one, because every existing account becomes an admin)
   6. `supabase/admin-panel.sql`
   7. `supabase/migrations/agent_pipeline.sql`
   8. `supabase/migrations/booking_cutoff.sql`
   9. `supabase/migrations/page_views.sql`
   10. `supabase/migrations/agent_audit.sql`
   11. `supabase/migrations/security_1_rate_limits_table.sql`
   12. `supabase/migrations/security_2_rate_limit_functions.sql`
   13. `supabase/migrations/security_3_holds_and_references.sql`
   14. `supabase/migrations/security_4_limit_booking_lookups.sql`

   `supabase/setup.sql` combines steps 1 and 2 for a new project. Never re-run `schema.sql` or `setup.sql` on a live project: their policies predate `admins.sql`.
4. Run `npm run dev` and open <http://localhost:3003>.
5. For payments locally, forward Stripe webhooks to `/api/stripe/webhook` with the Stripe CLI and put its signing secret in `STRIPE_WEBHOOK_SECRET`.

`npm run check:supabase` checks that the database is set up as the app expects.

## Future work

- Choose the triage model from measured edit rates and costs (see above).
- Let the owner give feedback on a dismissed draft, and feed common corrections back into the prompt.
- Retry a failed triage run automatically, and alert the owner when the canary fails two days running.
