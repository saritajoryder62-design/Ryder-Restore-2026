-- Ryder Restore — admin panel. Run once in the Supabase SQL editor, after
-- admins.sql and clients.sql. Safe to re-run.

-- book_seats() confirms seats without taking a payment. Guests now book
-- through hold_seats() and Stripe (payments.sql), so only the server may call
-- it, for manual bookings made from the admin panel. Until this runs, anyone
-- holding the public key — which every visitor's browser has — can book
-- confirmed seats without paying.
revoke all on function public.book_seats(text, text, text, text, int)
  from public, anon, authenticated;
grant execute on function public.book_seats(text, text, text, text, int) to service_role;

notify pgrst, 'reload schema';
