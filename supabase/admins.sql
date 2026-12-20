-- Ryder Restore — admin allowlist. Run once in the Supabase SQL editor.
--
-- Before this, every signed-in user counted as an admin. After it, only users
-- listed in public.admins can see bookings or change the roster. Every account
-- that exists when this runs is added as an admin, so run it before anyone
-- else can sign up.
--
-- Do NOT re-run on the live project: guests who signed in before guest sign-in
-- was removed still have accounts, and the insert below would make them admins.

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

insert into public.admins (user_id) select id from auth.users on conflict do nothing;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

drop policy if exists "locations writable by admins" on public.locations;
create policy "locations writable by admins" on public.locations
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "sessions writable by admins" on public.sessions;
create policy "sessions writable by admins" on public.sessions
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "bookings readable by admins" on public.bookings;
create policy "bookings readable by admins" on public.bookings
  for select to authenticated using (public.is_admin());

drop policy if exists "bookings writable by admins" on public.bookings;
create policy "bookings writable by admins" on public.bookings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Refunds are marked by the server with the service role key; no signed-in
-- user needs to call this directly.
revoke execute on function public.mark_refunded(text) from authenticated;
