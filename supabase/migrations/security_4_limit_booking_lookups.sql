-- Ryder Restore — booking security, part 4 of 4: limit booking lookups.
-- Run in the Supabase SQL editor AFTER the matching code is live. Safe to
-- re-run. The old code calls these functions with the public key, so running
-- this first breaks the manage-booking page until the new code is deployed.
--
-- 1. Ten wrong tries an hour for each email, counted inside find_booking(), so
--    it holds for every caller. A wrong try now RETURNS an empty row where it
--    used to raise BOOKING_NOT_FOUND, because raising would roll the count back.
-- 2. The public key can no longer call the three functions at all. This is
--    needed as well as the count: request headers such as "Accept:
--    application/vnd.pgrst.object+json" with a filter can make PostgREST itself
--    fail and roll back a call, which would undo the count. Only our server,
--    which never sends those, can call them now.
--
-- manage.sql still holds the old versions. Do not re-run it on the live project.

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
  v_key     text := 'manage:email:' || lower(btrim(coalesce(p_email, '')));
  v_allowed boolean;
begin
  -- Count first, whatever the answer turns out to be.
  v_allowed := public.take_rate_limit(v_key, 10, 3600);

  select * into v_booking
  from public.bookings
  where upper(btrim(reference)) = upper(btrim(p_reference))
    and lower(btrim(email)) = lower(btrim(p_email));

  -- A right answer is not counted. New, long references work even while the
  -- email is blocked: they cannot be guessed, so a stranger's wrong tries must
  -- not shut the real guest out. Old five-digit ones have to wait.
  if found and (v_allowed or v_booking.reference ~ '^RR-[0-9A-HJKMNP-TV-Z]{10}$') then
    perform public.give_back_rate_limit(v_key);
    return v_booking;
  end if;

  -- The count is already at its limit here, so losing this one is harmless.
  if not v_allowed then
    raise exception 'TOO_MANY_TRIES' using errcode = 'check_violation';
  end if;

  return null;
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
  -- No match. Return, do not raise: raising would undo the counted try.
  if v_booking.id is null then
    return null;
  end if;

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
  -- No match. Return, do not raise: raising would undo the counted try.
  if v_booking.id is null then
    return null;
  end if;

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

revoke all on function public.find_booking(text, text) from public, anon, authenticated;
revoke all on function public.cancel_booking(text, text) from public, anon, authenticated;
revoke all on function public.reschedule_booking(text, text, text) from public, anon, authenticated;

grant execute on function public.find_booking(text, text) to service_role;
grant execute on function public.cancel_booking(text, text) to service_role;
grant execute on function public.reschedule_booking(text, text, text) to service_role;

notify pgrst, 'reload schema';
