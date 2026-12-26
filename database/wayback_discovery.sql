-- VMOGSU ARCHIVE — Wayback CDX discovery review queue
-- Run once in Supabase SQL Editor for the existing project.
-- Stores public index metadata only. It does not store or download video files.

create table if not exists public.wayback_discovery_candidates (
  id uuid primary key default gen_random_uuid(),
  creator_username text not null check (
    creator_username = lower(creator_username)
    and creator_username ~ '^[a-z0-9._]{2,24}$'
  ),
  video_id text not null check (video_id ~ '^[0-9]{10,25}$'),
  canonical_url text not null unique check (canonical_url ~ '^https://www\.tiktok\.com/'),
  original_url text not null check (original_url ~ '^https://www\.tiktok\.com/'),
  source text not null default 'wayback_cdx' check (source = 'wayback_cdx'),
  capture_timestamp text not null check (capture_timestamp ~ '^[0-9]{14}$'),
  capture_status_code integer not null default 200 check (capture_status_code between 100 and 599),
  capture_mimetype text not null default 'text/html',
  review_status text not null default 'pending' check (
    review_status in ('pending', 'imported', 'rejected', 'already_archived')
  ),
  imported_link_id uuid references public.tiktok_links(id) on delete set null,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists idx_wayback_candidates_creator_status_capture
  on public.wayback_discovery_candidates
  (creator_username, review_status, capture_timestamp desc);

create index if not exists idx_wayback_candidates_imported_link_id
  on public.wayback_discovery_candidates (imported_link_id);

alter table public.wayback_discovery_candidates enable row level security;
revoke all on table public.wayback_discovery_candidates from anon, authenticated;
grant all on table public.wayback_discovery_candidates to service_role;
