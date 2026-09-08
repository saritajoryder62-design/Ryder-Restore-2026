-- Dummy booking, for checking the backend from the Supabase SQL editor.
-- Run after schema.sql and seed.sql. `node supabase/check.mjs --book` does the
-- same thing over the REST API, as an anonymous visitor would.

-- Books one seat on the earliest open future session, through the same
-- function the website uses.
select *
from public.book_seats(
  (
    select id
    from public.sessions
    where status = 'open'
      and date >= (now() at time zone 'Pacific/Auckland')::date
    order by date, start_time
    limit 1
  ),
  'Connection Check',
  'connection-check@example.test',
  '0270000000',
  1
);

-- Seat maths, as the public booking form sees it.
select session_id, capacity, seats_taken, seats_left
from public.session_availability
where seats_taken > 0
order by date, start_time;

-- Clean up when the check is done.
-- delete from public.bookings where email = 'connection-check@example.test';
