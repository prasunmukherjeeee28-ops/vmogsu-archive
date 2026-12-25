-- VMOGSU ARCHIVE — Supabase (PostgreSQL) Database Schema
-- Purpose: Store publicly accessible TikTok video URLs with decoded/verified IST upload dates.
-- Note: This archive ONLY stores original TikTok URLs and metadata. No video files are stored.

-- Enable pgcrypto for gen_random_uuid() if not already enabled
create extension if not exists pgcrypto;

-- ============================================================
-- 1. CREATORS TABLE
-- ============================================================
create table if not exists public.creators (
  id uuid primary key default gen_random_uuid(),
  username text not null unique check (
    username = lower(username)
    and username ~ '^[a-z0-9._]{2,24}$'
  ),
  display_name text not null check (char_length(display_name) between 1 and 80),
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

-- Seed the default target creator
insert into public.creators (username, display_name, is_default)
values ('vmogsurmom', 'Humble mogger', true)
on conflict (username) do update
  set display_name = excluded.display_name,
      is_default = true;

-- ============================================================
-- 2. ARCHIVED LINKS TABLE
-- ============================================================
create table if not exists public.tiktok_links (
  id uuid primary key default gen_random_uuid(),

  -- Unique TikTok numeric video/photo ID when extractable.
  -- Nullable so unverified/unresolved share links can still be archived safely
  -- without inventing IDs or dates.
  video_id text unique check (video_id is null or video_id ~ '^[0-9]{10,25}$'),

  -- Normalized canonical URL used for duplicate detection when video_id is null.
  canonical_url text not null unique check (canonical_url ~ '^https://'),

  -- Original submitted URL (cleaned of dangerous schemes)
  original_url text not null check (original_url ~ '^https://'),

  -- Resolved final TikTok URL (may match original_url for standard URLs)
  resolved_url text check (resolved_url is null or resolved_url ~ '^https://'),

  -- Creator username (lowercase, without leading @)
  creator_username text not null check (creator_username ~ '^[a-z0-9._]{2,24}$'),

  -- Content type: 'video', 'photo', or 'unknown'
  content_type text not null default 'video' check (content_type in ('video', 'photo', 'unknown')),

  -- Extracted upload timestamp in UTC (nullable for unverified records)
  upload_timestamp timestamptz,

  -- Upload date string in Asia/Kolkata (IST), format YYYY-MM-DD (nullable when unknown)
  upload_date_ist date,

  -- Whether the timestamp was decoded via Snowflake bit-shift, verified, or unverified
  verification_status text not null default 'unverified' check (
    verification_status in ('decoded_snowflake', 'verified', 'unverified')
  ),

  -- Optional human-readable note explaining why a record is unverified or special
  notes text check (notes is null or char_length(notes) <= 500),

  -- Record creation timestamp (UTC)
  date_added timestamptz not null default now()
);

-- ============================================================
-- 3. INDEXES
-- ============================================================
-- Primary query path: filter by creator and upload timestamp range
create index if not exists idx_tiktok_links_creator_upload_ts
  on public.tiktok_links (creator_username, upload_timestamp desc);

-- Fast exact IST date and month filtering
create index if not exists idx_tiktok_links_creator_upload_date_ist
  on public.tiktok_links (creator_username, upload_date_ist desc);

-- Fast dashboard "latest added" and "collected today" queries
create index if not exists idx_tiktok_links_date_added
  on public.tiktok_links (date_added desc);

-- Fast filtering by verification status
create index if not exists idx_tiktok_links_verification_status
  on public.tiktok_links (verification_status);

-- ============================================================
-- 4. ROW LEVEL SECURITY (RLS)
-- ============================================================
-- Enable RLS on both tables so the public anon key cannot read/write directly.
-- All database access goes strictly through Next.js server-side API routes
-- using SUPABASE_SERVICE_ROLE_KEY (which bypasses RLS on the server only).
alter table public.creators enable row level security;
alter table public.tiktok_links enable row level security;

-- Revoke direct anonymous/authenticated table privileges as defense in depth.
revoke all on table public.creators from anon, authenticated;
revoke all on table public.tiktok_links from anon, authenticated;

-- Explicitly grant full access to service_role (server-side only).
grant all on table public.creators to service_role;
grant all on table public.tiktok_links to service_role;

-- ============================================================
-- 5. VERIFICATION QUERY (optional — run manually after setup)
-- ============================================================
-- Example: IST date boundary check for 25 December 2026
--   Start (UTC): 2026-12-24T18:30:00Z
--   End   (UTC): 2026-12-25T18:30:00Z (exclusive)
--
-- select id, video_id, creator_username, original_url, upload_timestamp, upload_date_ist, verification_status
-- from public.tiktok_links
-- where creator_username = 'vmogsurmom'
--   and upload_timestamp >= '2026-12-24T18:30:00Z'
--   and upload_timestamp <  '2026-12-25T18:30:00Z'
-- order by upload_timestamp desc;
