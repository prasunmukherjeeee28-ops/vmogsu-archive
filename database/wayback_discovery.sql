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

-- Shared, database-backed hourly limit for Vercel serverless instances.
-- Only a keyed digest is stored; raw client IP addresses are not persisted.

create table if not exists public.wayback_scan_rate_limits (
  identifier_hash text not null check (identifier_hash ~ '^[a-f0-9]{32}$'),
  bucket_start timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (identifier_hash, bucket_start)
);

alter table public.wayback_scan_rate_limits enable row level security;
revoke all on table public.wayback_scan_rate_limits from public, anon, authenticated;
grant all on table public.wayback_scan_rate_limits to service_role;

-- The pepper is private to the database owner and is not exposed through PostgREST.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.wayback_scan_rate_limit_secret (
  singleton boolean primary key default true check (singleton is true),
  pepper uuid not null default gen_random_uuid()
);
insert into private.wayback_scan_rate_limit_secret (singleton)
values (true)
on conflict (singleton) do nothing;
revoke all on table private.wayback_scan_rate_limit_secret from public, anon, authenticated, service_role;

create or replace function public.consume_wayback_scan_rate_limit(
  p_identifier text,
  p_max integer default 1,
  p_window_seconds integer default 3600
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_bucket_start timestamptz;
  v_identifier_hash text;
  v_pepper uuid;
  v_request_count integer;
  v_retry_after integer;
begin
  if p_identifier is null or length(p_identifier) = 0 or length(p_identifier) > 512 then
    raise exception 'Invalid rate-limit identifier.';
  end if;
  if p_max < 1 or p_max > 1000 or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Invalid rate-limit configuration.';
  end if;

  select pepper into v_pepper
  from private.wayback_scan_rate_limit_secret
  where singleton = true;
  if v_pepper is null then
    raise exception 'Rate-limit secret is not configured.';
  end if;

  v_bucket_start := to_timestamp(
    floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds
  );
  -- A private database-held pepper prevents offline guessing of client identifiers.
  v_identifier_hash := md5(p_identifier || ':' || v_pepper::text);

  insert into public.wayback_scan_rate_limits as limits
    (identifier_hash, bucket_start, request_count)
  values
    (v_identifier_hash, v_bucket_start, 1)
  on conflict (identifier_hash, bucket_start)
  do update set request_count = limits.request_count + 1
  returning request_count into v_request_count;

  delete from public.wayback_scan_rate_limits
  where bucket_start < clock_timestamp() - interval '48 hours';

  v_retry_after := greatest(
    1,
    ceil(extract(epoch from (
      v_bucket_start + make_interval(secs => p_window_seconds) - clock_timestamp()
    )))::integer
  );

  return query
  select
    v_request_count <= p_max,
    case when v_request_count <= p_max then 0 else v_retry_after end;
end;
$function$;

revoke all on function public.consume_wayback_scan_rate_limit(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_wayback_scan_rate_limit(text, integer, integer)
  to service_role;
