-- Ryder Restore — saved posts from the content studio, and their photos.
-- Run once in the Supabase SQL editor. Safe to re-run.
-- Run this BEFORE deploying the code that goes with it.

-- ------------------------------------------------------------ content_drafts
-- One row per saved set of posts. posts holds the model's output as JSON:
-- [{ platform, caption, hashtags[], imageIdea }].

create table if not exists public.content_drafts (
  id           uuid primary key default gen_random_uuid(),
  brief        text not null,
  platform     text not null check (platform in ('instagram', 'facebook', 'both')),
  tone         text not null check (tone in ('warm', 'playful', 'calm')),
  posts        jsonb not null,
  promo_blurb  text not null default '',
  check_note   text not null default '',
  image_path   text,
  status       text not null default 'draft' check (status in ('draft', 'posted')),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  posted_at    timestamptz
);

create index if not exists content_drafts_recent_idx on public.content_drafts (created_at desc);

-- RLS on with no policies: only the service role reads or writes it, and the
-- API routes check for an admin first. Same as agent_runs.
alter table public.content_drafts enable row level security;
revoke all on public.content_drafts from anon, authenticated;

-- ------------------------------------------------------------------ storage
-- Private bucket for post photos. The dashboard shows them through short-lived
-- signed URLs, so nothing in here is public until you post it yourself.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('content-images', 'content-images', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

notify pgrst, 'reload schema';
