-- Ryder Restore — a log of every cancellation and move, for the admin
-- dashboard's "Booking changes" panel, including refunds still to decide.
-- Run once in the Supabase SQL editor. Safe to re-run.

create table if not exists public.booking_events (
  id               uuid primary key default gen_random_uuid(),
  booking_id       uuid references public.bookings (id) on delete cascade,
  reference        text not null,
  guest_name       text not null,
  seats            integer not null,
  kind             text not null check (kind in ('cancelled', 'moved')),
  actor            text not null check (actor in ('guest', 'admin')),
  from_session_id  text,
  to_session_id    text,
  amount_cents     integer,
  refunded         boolean not null default false,
  -- Paid, cancelled and not refunded: the owner decides. Cleared once decided.
  refund_pending   boolean not null default false,
  resolved_at      timestamptz,
  resolution       text check (resolution in ('refunded', 'kept')),
  created_at       timestamptz not null default now()
);

create index if not exists booking_events_recent_idx on public.booking_events (created_at desc);

-- Service role only, behind an admin check in the server actions.
alter table public.booking_events enable row level security;
revoke all on public.booking_events from anon, authenticated;

notify pgrst, 'reload schema';
