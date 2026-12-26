# Wayback CDX discovery

This feature checks the Internet Archive's public CDX index for the selected
creator's standard TikTok video URL pattern. It does **not** scrape TikTok,
open archived replay pages, download media, or bypass sign-in, paywalls, or
anti-bot restrictions.

## Preview and production access

For a private archive, set `REQUIRE_ADMIN_FOR_READ=true` in both the
Production and Preview environments. This keeps dashboard and creator read
endpoints protected on preview deployments as well as the live site.

## One-time Supabase setup

1. Open the Supabase project used by VMOGSU ARCHIVE.
2. Open **SQL Editor** and create a new query.
3. Paste and run the complete contents of `database/wayback_discovery.sql`.
4. Return to VMOGSU ARCHIVE and open the **Wayback Discovery** panel.

The existing `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and
`ADMIN_API_KEY` settings are reused. No new secret is required.

## Using the review queue

1. Unlock the archive with the existing Admin Key.
2. Select the creator in the archive.
3. Press **Scan Wayback CDX**. The scan performs one bounded CDX query, with
   at most 100 results, and stores new matches in the pending review queue.
4. Review each canonical TikTok URL and its CDX capture timestamp.
5. Press **Approve & add** to add the URL to the existing archive, or **Reject**
   to remove it from the pending queue.

The capture timestamp is when the Internet Archive captured the page. It is
not the TikTok publication date. The archive's existing video-ID timestamp
decoder remains an undocumented heuristic and can mark dates unverified.

## Shared scan rate limit

The scan endpoint allows one request per client IP in each one-hour UTC window.
It uses Upstash Redis when configured; otherwise it uses the atomic
`consume_wayback_scan_rate_limit` PostgreSQL function installed by the SQL
script. PostgreSQL stores only a keyed digest of the client identifier using a
private database-held pepper, not the raw IP address. The in-memory limiter remains a fallback only when a shared
backend is unavailable, and is not global across Vercel instances.

## Rate limits and availability

The application limits CDX scans to one per IP per hour (using Upstash Redis
when configured, with the project's existing in-memory fallback otherwise).
A Wayback HTTP 429 is passed back to the admin with its Retry-After value.
The application does not retry, rotate identities, or attempt to get around
a block. If the Internet Archive blocks access, stop scanning and follow its
published contact guidance.

CDX results prove only that an index entry exists. They do not guarantee that
the replay is playable or that the video file is available. The queue is
discovery assistance, not a complete list of every video posted by a creator.
