-- Ryder Restore — Stripe payments.
-- Run this file on its own in the Supabase SQL editor, after schema.sql,
-- seed.sql and manage.sql. Safe to re-run.
--
-- Money model: a guest holds seats while they pay, and the booking only becomes
-- 'confirmed' once Stripe says the payment succeeded. An abandoned checkout
-- expires on its own, so seats are never stranded.

-- ------------------------------------------------------------------ columns

alter table public.bookings add column if not exists stripe_session_id text;
alter table public.bookings add column if not exists stripe_payment_intent text;
alter table public.bookings add column if not exists amount_cents int;
alter table public.bookings add column if not exists paid_at timestamptz;
alter table public.bookings add column if not exists refunded_at timestamptz;
-- Only ever set on a 'pending' row: when the hold lapses.
alter table public.bookings add column if not exists expires_at timestamptz;

create index if not exists bookings_stripe_session_idx
  on public.bookings (stripe_session_id);

alter table public.bookings drop constraint if exists bookings_status_check;
alter table public.bookings add constraint bookings_status_check
  check (status in ('pending', 'confirmed', 'refunded', 'cancelled'));

-- ------------------------------------------------------------- availability
-- A live hold occupies a seat exactly like a paid booking does. An expired one
-- does not, so seats come back without a cleanup job running.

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
  coalesce(
    sum(b.seats) filter (
      where b.status = 'confirmed'
         or (b.status = 'pending' and b.expires_at > now())
    ),
    0
  )::int as seats_taken,
  greatest(
    0,
    s.capacity - coalesce(
      sum(b.seats) filter (
        where b.status = 'confirmed'
           or (b.status = 'pending' and b.expires_at > now())
      ),
      0
    )
  )::int as seats_left
from public.sessions s
left join public.bookings b on b.session_id = s.id
group by s.id;

grant select on public.session_availability to anon, authenticated;
-- Supabase gives new objects in public every privilege by default. This view
-- adds up bookings, so it cannot be written to anyway, but keep it read-only.
revoke insert, update, delete, truncate, references, trigger
  on public.session_availability from anon, authenticated;

-- -------------------------------------------------------------- hold_seats
-- Replaces book_seats() as the entry point. Same row lock, but the booking is
-- created 'pending' and is not a real seat until Stripe confirms payment.

create or replace function public.hold_seats(
  p_session_id text,
  p_name       text,
  p_email      text,
  p_phone      text,
  p_seats      int,
  p_hold_minutes int default 30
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

  -- Sessions are scheduled in New Zealand time. Online booking stops 15 minutes
  -- before the start (a 9 pm session takes its last booking before 8:45 pm).
  -- Keep the 15 in step with BOOKING_CUTOFF_MINUTES in lib/data.ts.
  if ((v_session.date + v_session.start_time) at time zone 'Pacific/Auckland') <= now() then
    raise exception 'SESSION_PAST' using errcode = 'check_violation';
  end if;

  if ((v_session.date + v_session.start_time) at time zone 'Pacific/Auckland')
       - interval '15 minutes' <= now() then
    raise exception 'SESSION_CUTOFF' using errcode = 'check_violation';
  end if;

  -- Tidy up long-dead holds so they never accumulate.
  delete from public.bookings
  where status = 'pending'
    and expires_at < now() - interval '1 day';

  select coalesce(sum(seats), 0) into v_taken
  from public.bookings
  where session_id = p_session_id
    and (status = 'confirmed' or (status = 'pending' and expires_at > now()));

  v_left := v_session.capacity - v_taken;

  if p_seats > v_left then
    raise exception 'NOT_ENOUGH_SEATS: % left', v_left using errcode = 'check_violation';
  end if;

  loop
    v_ref := 'RR-' || lpad((floor(random() * 100000))::int::text, 5, '0');
    exit when not exists (select 1 from public.bookings where reference = v_ref);
  end loop;

  insert into public.bookings (
    session_id, name, email, phone, seats, reference, status, expires_at
  )
  values (
    p_session_id, btrim(p_name), lower(btrim(p_email)), btrim(p_phone), p_seats,
    v_ref, 'pending', now() + make_interval(mins => p_hold_minutes)
  )
  returning * into v_booking;

  return v_booking;
end;
$$;

-- ------------------------------------------------------- attach_checkout_id
-- Called straight after the Stripe Checkout Session is created, so the webhook
-- can find the held booking again.

create or replace function public.attach_checkout(
  p_reference          text,
  p_stripe_session_id  text,
  p_amount_cents       int
)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
begin
  update public.bookings
  set stripe_session_id = p_stripe_session_id,
      amount_cents      = p_amount_cents
  where upper(reference) = upper(btrim(p_reference))
    and status = 'pending'
  returning * into v_booking;

  if not found then
    raise exception 'BOOKING_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  return v_booking;
end;
$$;

-- --------------------------------------------------------- confirm_payment
-- The only way a booking becomes 'confirmed'. Idempotent: Stripe retries
-- webhooks, and the success page verifies the same session, so this runs more
-- than once for a single payment and must stay harmless when it does.

create or replace function public.confirm_payment(
  p_stripe_session_id   text,
  p_payment_intent      text,
  p_amount_cents        int
)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
begin
  select * into v_booking
  from public.bookings
  where stripe_session_id = p_stripe_session_id
  for update;

  if not found then
    raise exception 'BOOKING_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  -- Already done: return it unchanged rather than double-confirming.
  if v_booking.status = 'confirmed' then
    return v_booking;
  end if;

  if v_booking.status <> 'pending' then
    raise exception 'NOT_PENDING' using errcode = 'check_violation';
  end if;

  update public.bookings
  set status                = 'confirmed',
      stripe_payment_intent = p_payment_intent,
      amount_cents          = coalesce(p_amount_cents, amount_cents),
      paid_at               = now(),
      expires_at            = null
  where id = v_booking.id
  returning * into v_booking;

  return v_booking;
end;
$$;

-- --------------------------------------------------------- mark_refunded
-- Bookkeeping only; the money moves through the Stripe API, not here.

create or replace function public.mark_refunded(p_reference text)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
begin
  update public.bookings
  set status      = 'refunded',
      refunded_at = now()
  where upper(reference) = upper(btrim(p_reference))
  returning * into v_booking;

  if not found then
    raise exception 'BOOKING_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  return v_booking;
end;
$$;

-- --------------------------------------------------------------- privileges
-- hold_seats is the guest's entry point and stays open to anon. Everything that
-- decides a booking is paid is reachable only with the service role key, which
-- lives on the server: an anonymous caller must never be able to confirm a
-- booking it has not paid for.

-- Supabase grants EXECUTE on new public functions to anon and authenticated as
-- a default privilege, so revoking from PUBLIC alone leaves those role grants
-- in place. Every role that must not reach these is named explicitly.
revoke all on function public.hold_seats(text, text, text, text, int, int)
  from public, anon, authenticated;
revoke all on function public.attach_checkout(text, text, int)
  from public, anon, authenticated;
revoke all on function public.confirm_payment(text, text, int)
  from public, anon, authenticated;
revoke all on function public.mark_refunded(text)
  from public, anon, authenticated;

-- The guest's only entry point.
grant execute on function public.hold_seats(text, text, text, text, int, int) to anon, authenticated;

-- Everything that decides a booking is paid runs with the service role key,
-- which never leaves the server.
grant execute on function public.attach_checkout(text, text, int) to service_role;
grant execute on function public.confirm_payment(text, text, int) to service_role;
grant execute on function public.mark_refunded(text) to service_role, authenticated;

-- book_seats() stays in place for the admin path and for anything still calling
-- it, but the website now goes through hold_seats().

notify pgrst, 'reload schema';
