-- Ryder Restore — guest self-service functions (reschedule + cancel).
-- Run this file on its own in the Supabase SQL editor.
--
-- Deliberately contains no 'create table': the dashboard's auto-RLS helper
-- rewrites scripts that do, and it mistakes PL/pgSQL row variables for real
-- tables, which truncates these function bodies mid-dollar-quote.
-- Safe to re-run.

-- 'cancelled' joins the existing statuses. Cancelled seats free up, because
-- both book_seats() and session_availability only count 'confirmed'.
alter table public.bookings drop constraint if exists bookings_status_check;
alter table public.bookings add constraint bookings_status_check
  check (status in ('confirmed', 'refunded', 'cancelled'));

create or replace function public.find_booking(
  p_reference text,
  p_email     text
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
  where upper(btrim(reference)) = upper(btrim(p_reference))
    and lower(btrim(email)) = lower(btrim(p_email));

  if not found then
    raise exception 'BOOKING_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  return v_booking;
end;
$$;

create or replace function public.cancel_booking(
  p_reference text,
  p_email     text
)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
  v_session public.sessions%rowtype;
begin
  v_booking := public.find_booking(p_reference, p_email);

  if v_booking.status = 'cancelled' then
    raise exception 'ALREADY_CANCELLED' using errcode = 'check_violation';
  end if;

  if v_booking.status = 'refunded' then
    raise exception 'ALREADY_REFUNDED' using errcode = 'check_violation';
  end if;

  select * into v_session from public.sessions where id = v_booking.session_id;

  if v_session.date < (now() at time zone 'Pacific/Auckland')::date then
    raise exception 'SESSION_PAST' using errcode = 'check_violation';
  end if;

  update public.bookings
  set status = 'cancelled'
  where id = v_booking.id
  returning * into v_booking;

  return v_booking;
end;
$$;

create or replace function public.reschedule_booking(
  p_reference      text,
  p_email          text,
  p_new_session_id text
)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_booking public.bookings%rowtype;
  v_session public.sessions%rowtype;
  v_taken   int;
begin
  v_booking := public.find_booking(p_reference, p_email);

  if v_booking.status <> 'confirmed' then
    raise exception 'NOT_CONFIRMED' using errcode = 'check_violation';
  end if;

  if v_booking.session_id = p_new_session_id then
    raise exception 'SAME_SESSION' using errcode = 'check_violation';
  end if;

  -- Lock the target session so two people moving onto the last seats at the
  -- same moment cannot both win, exactly as book_seats() does.
  select * into v_session
  from public.sessions
  where id = p_new_session_id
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
  where session_id = p_new_session_id and status = 'confirmed';

  if v_booking.seats > v_session.capacity - v_taken then
    raise exception 'NOT_ENOUGH_SEATS: % left', v_session.capacity - v_taken
      using errcode = 'check_violation';
  end if;

  update public.bookings
  set session_id = p_new_session_id
  where id = v_booking.id
  returning * into v_booking;

  return v_booking;
end;
$$;

revoke all on function public.find_booking(text, text) from public;
revoke all on function public.cancel_booking(text, text) from public;
revoke all on function public.reschedule_booking(text, text, text) from public;

grant execute on function public.find_booking(text, text) to anon, authenticated;
grant execute on function public.cancel_booking(text, text) to anon, authenticated;
grant execute on function public.reschedule_booking(text, text, text) to anon, authenticated;
notify pgrst, 'reload schema';
