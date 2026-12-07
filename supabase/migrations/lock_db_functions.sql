-- Ryder Restore — lock functions the public key must not call.
-- Run once in the Supabase SQL editor. Safe to re-run.
--
-- book_seats() confirms seats without taking a payment and without the
-- booking cutoff. It is the admin path for walk-ins and is only called with
-- the service role key (app/actions.ts, bookSeats). schema.sql and
-- admin-panel.sql already revoke it from the public, but on 2026-12-07 the
-- live database again granted EXECUTE to anon and authenticated, most likely
-- because the function was dropped and re-created and Supabase's default
-- privileges granted it back. supabase/check.mjs (section 6) tests for this.
--
-- refresh_total_sessions() and inherit_is_member() are trigger functions on
-- bookings. Postgres will not run a trigger function as a direct call, so this
-- only clears the advisor warning. Triggers still fire after the revoke,
-- because Postgres does not check EXECUTE when a trigger fires.
--
-- If you ever drop and re-create any of these functions, re-run this file.

revoke all on function public.book_seats(text, text, text, text, int)
  from public, anon, authenticated;
grant execute on function public.book_seats(text, text, text, text, int)
  to service_role;

revoke all on function public.refresh_total_sessions()
  from public, anon, authenticated;

revoke all on function public.inherit_is_member()
  from public, anon, authenticated;
