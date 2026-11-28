-- Ryder Restore — online booking cutoff.
-- Run once in the Supabase SQL editor, after payments.sql. Safe to re-run.
--
-- Before this, hold_seats() only refused sessions on a past *date*, so a 9 pm
-- session could still be booked at 9:30 pm the same night. Now online booking
-- stops 15 minutes before the start (a 9 pm session takes its last booking
-- before 8:45 pm), and a session that has started is refused as SESSION_PAST.
-- Session times are New Zealand wall-clock times, so they are read in
-- Pacific/Auckland. Keep the 15 in step with BOOKING_CUTOFF_MINUTES in
-- lib/data.ts.
--
-- Only hold_seats() changes: it is the guest's entry point. book_seats() (the
-- admin path) is left alone, so an admin can still add a walk-in late.
-- payments.sql carries the same definition, so re-running it keeps the cutoff.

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

-- create or replace keeps existing grants, but restate them so this file is
-- correct on its own.
revoke all on function public.hold_seats(text, text, text, text, int, int)
  from public, anon, authenticated;
grant execute on function public.hold_seats(text, text, text, text, int, int) to anon, authenticated;

notify pgrst, 'reload schema';
