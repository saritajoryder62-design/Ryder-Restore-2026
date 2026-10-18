-- Ryder Restore — client accounts. Run once in the Supabase SQL editor, after
-- admins.sql. Safe to re-run.
--
-- A guest signs in with an emailed link, which proves they own the address.
-- This lets them read the bookings made under that address, and nothing else.
-- Changes still go through cancel_booking / reschedule_booking, which check the
-- reference and email themselves, so guests get no write access here.

drop policy if exists "bookings readable by owner" on public.bookings;
create policy "bookings readable by owner" on public.bookings
  for select to authenticated
  using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
