-- Ryder Restore — daily synthetic health check and AI triage pipeline.
-- Run once in the Supabase SQL editor, after payments.sql. Safe to re-run.
--
-- No function bodies in here on purpose: the dashboard's auto-RLS helper
-- rewrites scripts that contain 'create table' and corrupts function bodies
-- (see the note at the end of schema.sql).
--
-- Every table below is server-only. RLS is on with no policies, so the public
-- and signed-in keys read nothing; the API routes use the service role key
-- after checking the caller is an admin or the Vercel cron.

-- ----------------------------------------------------------------- bookings
-- Marks the daily test booking so it never counts as a real customer.

alter table public.bookings
  add column if not exists is_synthetic boolean not null default false;

create index if not exists bookings_synthetic_idx
  on public.bookings (is_synthetic) where is_synthetic;

-- ---------------------------------------------------------------- enquiries

create table if not exists public.enquiries (
  id             uuid primary key default gen_random_uuid(),
  customer_name  text not null check (length(btrim(customer_name)) between 2 and 120),
  customer_email text not null check (position('@' in customer_email) > 1),
  message        text not null check (length(btrim(message)) between 5 and 4000),
  is_synthetic   boolean not null default false,
  status         text not null default 'unprocessed'
                 check (status in ('unprocessed', 'triaged')),
  created_at     timestamptz not null default now()
);

create index if not exists enquiries_status_idx on public.enquiries (status, created_at);

-- --------------------------------------------------------------- prep_tasks
-- Prep is done per session (one fire, one water tank), so session_id is what
-- stops a second triage run writing the same tasks again. booking_id is only
-- set when a task is about one guest in particular.

create table if not exists public.prep_tasks (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  notes      text not null default '',
  session_id text references public.sessions (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete set null,
  priority   text not null default 'normal' check (priority in ('high', 'normal')),
  status     text not null default 'todo' check (status in ('todo', 'done')),
  created_at timestamptz not null default now()
);

create index if not exists prep_tasks_session_idx on public.prep_tasks (session_id);
create index if not exists prep_tasks_status_idx on public.prep_tasks (status, created_at);

-- ------------------------------------------------------------- email_drafts

create table if not exists public.email_drafts (
  id             uuid primary key default gen_random_uuid(),
  customer_name  text not null,
  customer_email text not null,
  draft_subject  text not null,
  draft_body     text not null,
  ai_summary     text not null default '',
  booking_id     uuid references public.bookings (id) on delete set null,
  enquiry_id     uuid references public.enquiries (id) on delete cascade,
  is_synthetic   boolean not null default false,
  status         text not null default 'pending'
                 check (status in ('pending', 'sent', 'dismissed')),
  sent_at        timestamptz,
  created_at     timestamptz not null default now()
);

-- One draft per booking and one per enquiry, enforced by the database, so a
-- double click or a cron run overlapping a manual run cannot queue two.
create unique index if not exists email_drafts_booking_once
  on public.email_drafts (booking_id) where booking_id is not null;
create unique index if not exists email_drafts_enquiry_once
  on public.email_drafts (enquiry_id) where enquiry_id is not null;

create index if not exists email_drafts_status_idx on public.email_drafts (status, created_at);

-- ------------------------------------------------------ agent_health_checks
-- One row per synthetic run. The dashboard badge reads the newest.

create table if not exists public.agent_health_checks (
  id         uuid primary key default gen_random_uuid(),
  status     text not null check (status in ('ok', 'degraded', 'failed')),
  checks     jsonb not null default '[]'::jsonb,
  source     text not null default 'manual' check (source in ('manual', 'cron')),
  created_at timestamptz not null default now()
);

create index if not exists agent_health_checks_recent_idx
  on public.agent_health_checks (created_at desc);

-- --------------------------------------------------------------------- RLS

alter table public.enquiries           enable row level security;
alter table public.prep_tasks          enable row level security;
alter table public.email_drafts        enable row level security;
alter table public.agent_health_checks enable row level security;

revoke all on public.enquiries           from anon, authenticated;
revoke all on public.prep_tasks          from anon, authenticated;
revoke all on public.email_drafts        from anon, authenticated;
revoke all on public.agent_health_checks from anon, authenticated;

notify pgrst, 'reload schema';
