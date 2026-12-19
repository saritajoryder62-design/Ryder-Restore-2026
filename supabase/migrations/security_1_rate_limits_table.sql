-- Ryder Restore — booking security, part 1 of 4: the try counter's table.
-- Run in the Supabase SQL editor BEFORE deploying the matching code, then run
-- parts 2 and 3. Safe to re-run.
--
-- On its own because the dashboard's auto-RLS helper rewrites scripts that make
-- tables, and corrupts function bodies in the same script (see manage.sql).
--
-- One row per thing being counted (an email or an IP address). The key is
-- stored as a SHA-256 hash, and rows are deleted after about a day.

create table if not exists public.rate_limits (
  key          text primary key,
  window_start timestamptz not null default now(),
  hits         int not null default 0
);

create index if not exists rate_limits_window_idx on public.rate_limits (window_start);

-- Only reached through the functions in part 2.
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

notify pgrst, 'reload schema';
