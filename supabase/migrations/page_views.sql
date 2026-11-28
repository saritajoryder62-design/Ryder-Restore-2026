-- Ryder Restore — page view counter for the admin dashboard.
-- Run once in the Supabase SQL editor, after agent_pipeline.sql. Safe to re-run.
--
-- One row per page view: the path and the time, nothing else. No IP address,
-- no cookie, no visitor id, so there is nothing here that identifies a person.
-- Rows older than 90 days are deleted by the daily health check.

create table if not exists public.page_views (
  id        bigint generated always as identity primary key,
  path      text not null check (length(path) between 1 and 200),
  viewed_at timestamptz not null default now()
);

create index if not exists page_views_when_idx on public.page_views (viewed_at);

-- Views per page per New Zealand day, so the dashboard reads a few dozen rows
-- instead of every view. security_invoker keeps it behind the table's RLS.
create or replace view public.page_view_daily
with (security_invoker = true) as
select
  (viewed_at at time zone 'Pacific/Auckland')::date as day,
  path,
  count(*)::int as views
from public.page_views
group by 1, 2;

-- Server-only, like the other agent tables: written and read with the service
-- role key from /api/page-view and the admin dashboard.
alter table public.page_views enable row level security;

revoke all on public.page_views      from anon, authenticated;
revoke all on public.page_view_daily from anon, authenticated;

notify pgrst, 'reload schema';
