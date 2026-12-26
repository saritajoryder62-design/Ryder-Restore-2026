-- Ryder Restore — schema.
-- Run once in the Supabase SQL editor, then run seed.sql.
--
-- Never re-run this on the live project: its policies predate admins.sql and
-- would let any signed-in guest read every booking. If it does get re-run, run
-- admins.sql and admin-panel.sql straight after.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- locations

create table if not exists public.locations (
  id          text primary key,
  name        text not null,
  region      text not null,
  meet_point  text not null,
  blurb       text not null,
  image       text not null,
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now()
);

-- ----------------------------------------------------------------- sessions

create table if not exists public.sessions (
  id          text primary key,
  location_id text not null references public.locations (id) on delete restrict,
  date        date not null,
  start_time  time not null,
  capacity    int  not null default 8 check (capacity between 1 and 20),
  status      text not null default 'open' check (status in ('open', 'closed')),
  created_at  timestamptz not null default now(),
  unique (location_id, date, start_time)
);

create index if not exists sessions_when_idx on public.sessions (date, start_time);

-- ----------------------------------------------------------------- bookings

create table if not exists public.bookings (
  id          uuid primary key default gen_random_uuid(),
  session_id  text not null references public.sessions (id) on delete cascade,
  name        text not null check (length(btrim(name)) between 2 and 120),
  email       text not null check (position('@' in email) > 1),
  phone       text not null check (length(btrim(phone)) between 6 and 40),
  seats       int  not null check (seats between 1 and 20),
  status      text not null default 'confirmed' check (status in ('confirmed', 'refunded')),
  reference   text not null unique,
  created_at  timestamptz not null default now()
);

create index if not exists bookings_session_idx on public.bookings (session_id);

-- ------------------------------------------------------------- availability
-- Public-safe view: seat counts with no customer data in it.
--
-- Runs as the view owner rather than the caller (security_invoker = false).
-- Anonymous visitors have no select policy on bookings, so an invoker-rights
-- view would count zero booked seats for them and every session would look
-- empty. Only the aggregate leaves the view, so no customer row is exposed.

drop view if exists public.session_availability;

create view public.session_availability
with (security_invoker = false) as
select
  s.id            as session_id,
  s.location_id,
  s.date,
  s.start_time,
  s.capacity,
  s.status,
  coalesce(sum(b.seats) filter (where b.status = 'confirmed'), 0)::int as seats_taken,
  greatest(
    0,
    s.capacity - coalesce(sum(b.seats) filter (where b.status = 'confirmed'), 0)
  )::int as seats_left
from public.sessions s
left join public.bookings b on b.session_id = s.id
group by s.id;

grant select on public.session_availability to anon, authenticated;
-- Supabase gives new objects in public every privilege by default. This view
-- adds up bookings, so it cannot be written to anyway, but keep it read-only.
revoke insert, update, delete, truncate, references, trigger
  on public.session_availability from anon, authenticated;

-- -------------------------------------------------------------- book_seats
-- The only supported way to create a booking. Locks the session row, so two
-- people reserving the last seats at the same moment cannot both win.

create or replace function public.book_seats(
  p_session_id text,
  p_name       text,
  p_email      text,
  p_phone      text,
  p_seats      int
)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.sessions%rowtype;
  v_taken   int;
  v_left    int;
  v_ref     text;
  v_booking public.bookings%rowtype;
begin
  if p_seats is null or p_seats < 1 or p_seats > 20 then
    raise exception 'INVALID_SEATS' using errcode = 'check_violation';
  end if;

  select * into v_session
  from public.sessions
  where id = p_session_id
  for update;

  if not found then
    raise exception 'SESSION_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  if v_session.status <> 'open' then
    raise exception 'SESSION_CLOSED' using errcode = 'check_violation';
  end if;

  if v_session.date < (now() at time zone 'Pacific/Auckland')::date then
    raise exception 'SESSION_PAST' using errcode = 'check_violation';
  end if;

  select coalesce(sum(seats), 0) into v_taken
  from public.bookings
  where session_id = p_session_id and status = 'confirmed';

  v_left := v_session.capacity - v_taken;

  if p_seats > v_left then
    raise exception 'NOT_ENOUGH_SEATS: % left', v_left using errcode = 'check_violation';
  end if;

  -- Short human-readable reference, retried on the (unlikely) collision.
  loop
    v_ref := 'RR-' || lpad((floor(random() * 100000))::int::text, 5, '0');
    exit when not exists (select 1 from public.bookings where reference = v_ref);
  end loop;

  insert into public.bookings (session_id, name, email, phone, seats, reference)
  values (p_session_id, btrim(p_name), lower(btrim(p_email)), btrim(p_phone), p_seats, v_ref)
  returning * into v_booking;

  return v_booking;
end;
$$;

-- Confirms seats without payment, so only the server may call it. Guests book
-- through hold_seats() in payments.sql.
revoke all on function public.book_seats(text, text, text, text, int)
  from public, anon, authenticated;
grant execute on function public.book_seats(text, text, text, text, int) to service_role;

-- --------------------------------------------------------------------- RLS
-- Anonymous visitors read the roster and nothing else. Every write, and every
-- read of customer data, needs a signed-in admin.

alter table public.locations enable row level security;
alter table public.sessions  enable row level security;
alter table public.bookings  enable row level security;

drop policy if exists "locations readable by anyone" on public.locations;
create policy "locations readable by anyone"
  on public.locations for select
  to anon, authenticated
  using (true);

drop policy if exists "locations writable by admins" on public.locations;
create policy "locations writable by admins"
  on public.locations for all
  to authenticated
  using (true)
  with check (true);

drop policy if exists "sessions readable by anyone" on public.sessions;
create policy "sessions readable by anyone"
  on public.sessions for select
  to anon, authenticated
  using (true);

drop policy if exists "sessions writable by admins" on public.sessions;
create policy "sessions writable by admins"
  on public.sessions for all
  to authenticated
  using (true)
  with check (true);

-- No anon select policy on bookings: names, emails and phone numbers are only
-- readable once signed in. Anonymous inserts go through book_seats() instead.
drop policy if exists "bookings readable by admins" on public.bookings;
create policy "bookings readable by admins"
  on public.bookings for select
  to authenticated
  using (true);

drop policy if exists "bookings writable by admins" on public.bookings;
create policy "bookings writable by admins"
  on public.bookings for all
  to authenticated
  using (true)
  with check (true);


-- ------------------------------------------------------- guest self-service
-- The reschedule and cancel functions live in supabase/manage.sql, and must
-- be run as a separate script. The dashboard's auto-RLS helper rewrites any
-- script containing 'create table' and corrupts those function bodies.
