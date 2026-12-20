-- Ryder Restore — booking security, part 3 of 4: fixed hold time and
-- references that cannot be guessed.
-- Run in the Supabase SQL editor after part 2 and BEFORE deploying the matching
-- code. Safe to re-run, and safe with the site that is live now.
--
-- Existing RR-12345 references are left as they are and keep working.
--
-- payments.sql, booking_cutoff.sql, schema.sql and setup.sql still hold the old
-- versions of these functions. If you ever re-run one, re-run this file after.

-- 'RR-' plus 10 characters from a 32-character alphabet with no I, L, O or U.
-- That is 50 random bits, about 1.1 million billion possibilities.
-- gen_random_uuid() is cryptographically secure, unlike random(). Bytes 6 and 8
-- of a UUID hold fixed version bits, so they are skipped. 256 divides evenly by
-- 32, so every character is equally likely.
create or replace function public.new_booking_reference()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  c_alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  v_bytes bytea;
  v_ref   text;
  v_index int;
begin
  loop
    v_bytes := uuid_send(gen_random_uuid());
    v_ref := 'RR-';
    foreach v_index in array array[0, 1, 2, 3, 4, 5, 9, 10, 11, 12] loop
      v_ref := v_ref || substr(c_alphabet, (get_byte(v_bytes, v_index) & 31) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.bookings where reference = v_ref);
  end loop;
  return v_ref;
end;
$$;

revoke all on function public.new_booking_reference() from public, anon, authenticated;

-- The website's entry point, callable with the public key. p_hold_minutes is
-- still accepted so existing callers keep working, but it is ignored: a caller
-- could pass years and take every seat off sale.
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
  -- Keep in step with HOLD_MINUTES in lib/stripe/client.ts.
  c_hold constant interval := interval '30 minutes';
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

  v_ref := public.new_booking_reference();

  insert into public.bookings (
    session_id, name, email, phone, seats, reference, status, expires_at
  )
  values (
    p_session_id, btrim(p_name), lower(btrim(p_email)), btrim(p_phone), p_seats,
    v_ref, 'pending', now() + c_hold
  )
  returning * into v_booking;

  return v_booking;
end;
$$;

revoke all on function public.hold_seats(text, text, text, text, int, int)
  from public, anon, authenticated;
grant execute on function public.hold_seats(text, text, text, text, int, int)
  to anon, authenticated, service_role;

-- The admin path for walk-ins. Only the reference changes.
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

  v_ref := public.new_booking_reference();

  insert into public.bookings (session_id, name, email, phone, seats, reference)
  values (p_session_id, btrim(p_name), lower(btrim(p_email)), btrim(p_phone), p_seats, v_ref)
  returning * into v_booking;

  return v_booking;
end;
$$;

revoke all on function public.book_seats(text, text, text, text, int)
  from public, anon, authenticated;
grant execute on function public.book_seats(text, text, text, text, int) to service_role;

-- Cut short any unpaid hold that was made with an overlong time.
update public.bookings
set expires_at = created_at + interval '30 minutes'
where status = 'pending'
  and expires_at > created_at + interval '30 minutes';

notify pgrst, 'reload schema';
