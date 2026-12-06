-- Ryder Restore — send each booking's confirmation email exactly once.
-- Run once in the Supabase SQL editor. Safe to re-run.
--
-- A paid booking is confirmed from two places at about the same moment: the
-- Stripe webhook and the /book/confirmed page. Both used to decide they had
-- done the confirming and both sent the emails. Now whichever call stamps
-- confirmation_sent_at first sends them; the other sees it set and skips.

alter table public.bookings
  add column if not exists confirmation_sent_at timestamptz;

-- Bookings already confirmed have had their emails.
update public.bookings
   set confirmation_sent_at = coalesce(paid_at, created_at)
 where confirmation_sent_at is null
   and status = 'confirmed';

notify pgrst, 'reload schema';
