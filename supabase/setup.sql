-- Ryder Restore — core backend setup. Generated from schema.sql + seed.sql.
-- Paste the whole file into the Supabase SQL editor and press Run.
-- Then run supabase/manage.sql as a SEPARATE script.
-- For a new project only. Never re-run this on the live project: its policies
-- predate admins.sql and would let any signed-in guest read every booking. If
-- it does get re-run, run admins.sql and admin-panel.sql after.

-- Ryder Restore — schema.
-- Run once in the Supabase SQL editor, then run seed.sql.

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

-- Ryder Restore — seed data. Run after schema.sql.
-- Safe to re-run: existing rows are updated, bookings are untouched.

-- Retire any location no longer on the roster. Sessions that already carry
-- bookings are kept and closed instead of deleted, so guest records survive.
update public.sessions set status = 'closed'
where location_id not in ('ngakuru', 'hamurana', 'pukehina');

delete from public.sessions s
where s.location_id not in ('ngakuru', 'hamurana', 'pukehina')
  and not exists (select 1 from public.bookings b where b.session_id = s.id);

delete from public.locations
where id not in ('ngakuru', 'hamurana', 'pukehina')
  and not exists (select 1 from public.sessions s where s.location_id = locations.id);

insert into public.locations (id, name, region, meet_point, blurb, image, sort_order) values
  ('ngakuru', 'Ngākuru', 'Te Arawa / Rotorua district', 'The farm paddock or the Ngākuru Community Hall — we confirm which by email the day before', 'Farm country south of the lake. Wood smoke over the paddocks, cold water in the trough tanks, and neighbours who all know each other.', '/images/ngakuru.jpg', 0),
  ('hamurana', 'Hamurana Reserve', 'Te Arawa / Lake Rotorua', 'Reserve car park by the springs entrance, Hamurana Road', 'Spring-fed water at the northern end of the lake, redwoods overhead and a cold plunge that will take your breath clean away.', '/images/hamurana.jpg', 1),
  ('pukehina', 'Pukehina Beach', 'Bay of Plenty coast', 'Grass reserve by the surf club, Pukehina Parade', 'East-facing open sand, so the sunrise round comes up straight out of the sea. Long flat entry for the plunge between rounds.', '/images/pukehina.jpg', 2)
on conflict (id) do update set
  name = excluded.name,
  region = excluded.region,
  meet_point = excluded.meet_point,
  blurb = excluded.blurb,
  image = excluded.image,
  sort_order = excluded.sort_order;

insert into public.sessions (id, location_id, date, start_time, capacity, status) values
  ('ngakuru-2026-09-10-1630', 'ngakuru', '2026-09-10', '16:30', 8, 'open'),
  ('ngakuru-2026-09-10-1745', 'ngakuru', '2026-09-10', '17:45', 8, 'open'),
  ('ngakuru-2026-09-10-1900', 'ngakuru', '2026-09-10', '19:00', 8, 'open'),
  ('ngakuru-2026-09-12-1630', 'ngakuru', '2026-09-12', '16:30', 8, 'open'),
  ('ngakuru-2026-09-12-1745', 'ngakuru', '2026-09-12', '17:45', 8, 'open'),
  ('ngakuru-2026-09-12-1900', 'ngakuru', '2026-09-12', '19:00', 8, 'open'),
  ('ngakuru-2026-09-17-1630', 'ngakuru', '2026-09-17', '16:30', 8, 'open'),
  ('ngakuru-2026-09-17-1745', 'ngakuru', '2026-09-17', '17:45', 8, 'open'),
  ('ngakuru-2026-09-17-1900', 'ngakuru', '2026-09-17', '19:00', 8, 'open'),
  ('ngakuru-2026-09-19-1630', 'ngakuru', '2026-09-19', '16:30', 8, 'open'),
  ('ngakuru-2026-09-19-1745', 'ngakuru', '2026-09-19', '17:45', 8, 'open'),
  ('ngakuru-2026-09-19-1900', 'ngakuru', '2026-09-19', '19:00', 8, 'open'),
  ('hamurana-2026-09-08-0630', 'hamurana', '2026-09-08', '06:30', 8, 'open'),
  ('hamurana-2026-09-08-0745', 'hamurana', '2026-09-08', '07:45', 8, 'open'),
  ('hamurana-2026-09-08-1700', 'hamurana', '2026-09-08', '17:00', 8, 'open'),
  ('hamurana-2026-09-11-0630', 'hamurana', '2026-09-11', '06:30', 8, 'open'),
  ('hamurana-2026-09-11-0745', 'hamurana', '2026-09-11', '07:45', 8, 'open'),
  ('hamurana-2026-09-11-1700', 'hamurana', '2026-09-11', '17:00', 8, 'open'),
  ('hamurana-2026-09-15-0630', 'hamurana', '2026-09-15', '06:30', 8, 'open'),
  ('hamurana-2026-09-15-0745', 'hamurana', '2026-09-15', '07:45', 8, 'open'),
  ('hamurana-2026-09-15-1700', 'hamurana', '2026-09-15', '17:00', 8, 'open'),
  ('hamurana-2026-09-18-0630', 'hamurana', '2026-09-18', '06:30', 8, 'open'),
  ('hamurana-2026-09-18-0745', 'hamurana', '2026-09-18', '07:45', 8, 'open'),
  ('hamurana-2026-09-18-1700', 'hamurana', '2026-09-18', '17:00', 8, 'open'),
  ('pukehina-2026-09-09-0600', 'pukehina', '2026-09-09', '06:00', 8, 'open'),
  ('pukehina-2026-09-09-0715', 'pukehina', '2026-09-09', '07:15', 8, 'open'),
  ('pukehina-2026-09-09-1800', 'pukehina', '2026-09-09', '18:00', 8, 'open'),
  ('pukehina-2026-09-13-0600', 'pukehina', '2026-09-13', '06:00', 8, 'open'),
  ('pukehina-2026-09-13-0715', 'pukehina', '2026-09-13', '07:15', 8, 'open'),
  ('pukehina-2026-09-13-1800', 'pukehina', '2026-09-13', '18:00', 8, 'open'),
  ('pukehina-2026-09-16-0600', 'pukehina', '2026-09-16', '06:00', 8, 'open'),
  ('pukehina-2026-09-16-0715', 'pukehina', '2026-09-16', '07:15', 8, 'open'),
  ('pukehina-2026-09-16-1800', 'pukehina', '2026-09-16', '18:00', 8, 'open'),
  ('pukehina-2026-09-20-0600', 'pukehina', '2026-09-20', '06:00', 8, 'open'),
  ('pukehina-2026-09-20-0715', 'pukehina', '2026-09-20', '07:15', 8, 'open'),
  ('pukehina-2026-09-20-1800', 'pukehina', '2026-09-20', '18:00', 8, 'open')
on conflict (id) do nothing;

notify pgrst, 'reload schema';
