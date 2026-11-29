-- Ryder Restore — audit trail for AI drafts, and a log of every triage run.
-- Run once in the Supabase SQL editor, after agent_pipeline.sql and
-- page_views.sql. Safe to re-run.
--
-- Run this BEFORE deploying the code that goes with it: triage writes the
-- ai_* columns and send-draft writes approved_by, so both fail until they exist.
--
-- No function bodies in here, for the same reason as agent_pipeline.sql.

-- ------------------------------------------------------------- email_drafts
-- draft_subject / draft_body hold what the admin sends (edits included).
-- ai_subject / ai_body keep what the model wrote, so the two can be compared.

alter table public.email_drafts
  add column if not exists ai_subject   text,
  add column if not exists ai_body      text,
  add column if not exists approved_by  uuid references auth.users (id) on delete set null,
  add column if not exists edited       boolean not null default false,
  add column if not exists dismissed_by uuid references auth.users (id) on delete set null,
  add column if not exists dismissed_at timestamptz;

-- Older drafts: the closest thing to the model's text is what is stored now.
-- For a draft already sent, that may include the admin's edits, which is why
-- the dashboard's approval stats only count drafts that have approved_by set.
update public.email_drafts set ai_subject = draft_subject where ai_subject is null;
update public.email_drafts set ai_body    = draft_body    where ai_body    is null;

-- ---------------------------------------------------------------- agent_runs
-- One row per triage run, cron or dashboard button. Token counts come from the
-- model's reply; est_cost_nzd from the price table in lib/agent/runs.ts.

create table if not exists public.agent_runs (
  id             uuid primary key default gen_random_uuid(),
  source         text not null check (source in ('cron', 'manual')),
  model          text not null,
  started_at     timestamptz not null default now(),
  finished_at    timestamptz,
  input_tokens   integer not null default 0,
  output_tokens  integer not null default 0,
  est_cost_nzd   numeric(10, 4),
  tasks_created  integer not null default 0,
  drafts_created integer not null default 0,
  outcome        text not null
                 check (outcome in ('ok', 'nothing_to_do', 'not_configured', 'failed')),
  error          text
);

create index if not exists agent_runs_recent_idx on public.agent_runs (started_at desc);

-- --------------------------------------------------------------------- RLS
-- Same as agent_health_checks: RLS on with no policies, so only the service
-- role reads it, and the API routes check for an admin before they do.

alter table public.agent_runs enable row level security;
revoke all on public.agent_runs from anon, authenticated;

notify pgrst, 'reload schema';
