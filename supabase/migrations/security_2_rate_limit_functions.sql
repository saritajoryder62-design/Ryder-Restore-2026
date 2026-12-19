-- Ryder Restore — booking security, part 2 of 4: the try counter's functions.
-- Run in the Supabase SQL editor after part 1 and BEFORE deploying the matching
-- code. Safe to re-run. Changes nothing for the site that is live now.

-- Counts one try against p_key and says whether it is within the limit.
-- Returns false instead of raising an exception, because an exception rolls
-- back the transaction and would undo the count. The row lock taken by the
-- upsert makes simultaneous calls queue, so a burst cannot slip past.
create or replace function public.take_rate_limit(
  p_key            text,
  p_limit          int,
  p_window_seconds int
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key    text := encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  v_window interval := make_interval(secs => p_window_seconds);
  v_hits   int;
begin
  -- Tidy up a few old rows each time, skipping any another call is using.
  delete from public.rate_limits
  where key in (
    select r.key from public.rate_limits r
    where r.window_start < now() - interval '1 day'
    limit 50
    for update skip locked
  );

  insert into public.rate_limits as r (key, window_start, hits)
  values (v_key, now(), 1)
  on conflict (key) do update
  set hits = case
        when r.window_start <= now() - v_window then 1
        else least(r.hits, p_limit) + 1
      end,
      window_start = case
        when r.window_start <= now() - v_window then now()
        else r.window_start
      end
  returning r.hits into v_hits;

  return v_hits <= p_limit;
end;
$$;

-- Takes one try back, so that successful lookups are not counted.
create or replace function public.give_back_rate_limit(p_key text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.rate_limits
  set hits = greatest(hits - 1, 0)
  where key = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
$$;

-- Clears the failed booking lookups for one email. The admin panel calls this
-- before changing a booking, so nobody can block the owner by guessing.
create or replace function public.clear_booking_tries(p_email text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.rate_limits
  where key = encode(sha256(convert_to(
    'manage:email:' || lower(btrim(coalesce(p_email, ''))), 'UTF8')), 'hex');
$$;

-- Supabase grants new functions to anon and authenticated by default, so every
-- role is named. Anyone who could call these could lock other people out.
revoke all on function public.take_rate_limit(text, int, int) from public, anon, authenticated;
revoke all on function public.give_back_rate_limit(text) from public, anon, authenticated;
revoke all on function public.clear_booking_tries(text) from public, anon, authenticated;
grant execute on function public.take_rate_limit(text, int, int) to service_role;
grant execute on function public.give_back_rate_limit(text) to service_role;
grant execute on function public.clear_booking_tries(text) to service_role;

-- The new code calls these three with the service role key. Make sure it can,
-- before part 4 takes them away from the public key.
grant execute on function public.find_booking(text, text) to service_role;
grant execute on function public.cancel_booking(text, text) to service_role;
grant execute on function public.reschedule_booking(text, text, text) to service_role;

notify pgrst, 'reload schema';
