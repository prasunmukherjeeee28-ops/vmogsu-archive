# VMOGSU ARCHIVE

A lightweight, dark cinematic **Next.js 16** web application for collecting publicly accessible TikTok video URLs for **`@vmogsurmom`** (*Humble mogger*) and searching them by upload date in **IST (`Asia/Kolkata`)**.

> **Important scope & accuracy notes**
> - This app stores **only original and resolved TikTok URLs and metadata**. It does **not** download, host, stream, scrape, or bypass TikTok restrictions.
> - This archive contains **only links that have been submitted and collected**. It does not claim to contain every video posted by a creator.
> - Timestamp extraction via `Number(BigInt(videoId) >> 32n)` is an **undocumented Snowflake-style heuristic**, not an official TikTok guarantee. Decoded timestamps are range-validated; invalid or unresolvable links are saved as **`unverified`** instead of inventing a date.

## Features

- **Dashboard**: Total collected videos, collected today (IST), unverified count, active creator username, and latest added links (preferring `resolved_url || original_url`).
- **Link Submission (Admin-Protected)**: Single URL, multi-link paste, full TikTok share text extraction, Clipboard **Paste** button, and automatic duplicate detection (in-batch and in-database).
- **Safe Short-URL Resolution**: Resolves `vm.tiktok.com`, `vt.tiktok.com`, and `www.tiktok.com/t/...` share links server-side with manual redirect handling, strict host allowlisting, **DNS-rebinding-safe IP pinning** (`resolveAndAssertPublicIp` + custom `node:https` `lookup` preserving TLS SNI), immediate response-body/socket cleanup, hop limits, and an overall deadline timeout.
- **IST Date Search with Pagination**: Search by **specific date**, **entire month**, **date range**, or jump straight to **Today (IST)**. Uses exact half-open UTC intervals (`[startUtc, endUtc)`) and paginated results (`limit`, `offset`, `hasMore`, Previous/Next controls) so large archives never silently omit records.
  - Example for **25 December 2026 (IST)**: Start `2026-12-24T18:30:00Z` (inclusive) → End `2026-12-25T18:30:00Z` (exclusive).
- **Bulk Operations**: Select individual items, select all, copy all matching links (`resolved_url || original_url`), **full paginated Export TXT** (`queryAllLinks` — never truncates), and admin-protected bulk delete.
- **Creator Management**: Pre-configured for `@vmogsurmom` (*Humble mogger*) with support for adding additional creators.
- **PWA + Android Web Share Target**: Installable on Android with `manifest.json`, service worker (`public/sw.js`), and a `/share-target` handler so Android's share sheet can send TikTok links directly into the app when installed as a PWA (with an easy copy-and-paste fallback for browsers that do not support `share_target`).

## Tech Stack

- **Next.js 16.5.3** (stable, non-canary, App Router)
- **React 19.3.1** & **React DOM 19.3.1** (stable)
- **Node.js `>=20.9.0`** (required by Next.js 16)
- **Zero extra runtime dependencies** — talks directly to Supabase PostgREST and optional Upstash Redis REST API using native `fetch` on the server
- **Supabase (PostgreSQL Free Tier)** with Row Level Security (RLS) locked down so only the server-side `SUPABASE_SERVICE_ROLE_KEY` accesses the database
- **Vercel** deployment target (completely separate project from any existing app)
- **Node.js built-in test runner** (`node --test`)

## Security Highlights

- **Admin-Protected Mutations**: `POST /api/links`, `DELETE /api/links`, `DELETE /api/links/[id]`, and `POST /api/creators` all require `ADMIN_API_KEY` (`x-admin-key` or `Authorization: Bearer`), verified in constant time via `crypto.timingSafeEqual`.
- **Optional Read Protection**: `GET` endpoints (`/api/dashboard`, `/api/creators`, `/api/links`, `/api/links/[id]`, `/api/export`) are public read-only views by default (`REQUIRE_ADMIN_FOR_READ=false`). Set **`REQUIRE_ADMIN_FOR_READ=true`** for personal-only private access.
- **Shared Production Rate Limiting**: `POST /api/links` uses the **Upstash Redis REST API** (free tier) when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set. When omitted, it falls back to an **in-memory sliding-window limiter** (single warm serverless instance only — not globally consistent across cold starts). The active backend is reported in `GET /api/health` (`rateLimitBackend`) and `X-RateLimit-Backend`.
- **SSRF & DNS Rebinding Protection**: Strict TikTok domain allowlist, blocks non-HTTP(S) schemes, embedded credentials, custom ports, and private/loopback/link-local/metadata IPs; pins TCP connects to the validated public IP while keeping TLS SNI verification intact.
- **Hardened HTTP Headers**: `CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`.
- **No Exposed Secrets**: `SUPABASE_SERVICE_ROLE_KEY` and `UPSTASH_REDIS_REST_TOKEN` are strictly server-side.

## Real Public TikTok Timestamp Fixtures & Independent Sources

`tests/timestampDecoder.test.js` tests both synthetic IDs and real publicly cited TikTok video URLs:

| Creator & Video ID | Decoded UTC (Snowflake `>> 32n`) | IST Date | Independent Source & Scope |
|---|---|---|---|
| `@bellapoarch` / `6862153058223197445` | `2020-08-18T02:58:33.000Z` | `2020-08-18` | "M to the B" viral video — Wikipedia, HighSocial, and CringeMDb cite upload date **Aug 17, 2020 (US)** / **Aug 18, 2020 (UTC/IST)**. |
| `@charlidamelio` / `7109611188123651370` | `2022-06-15T23:22:29.000Z` | `2022-06-16` | Cited in *The Influence Agency* article published **June 30, 2022** (corroborates pre-June 30, 2022 upload, not the exact second). |
| `@zachking` / `7097227198926703918` | `2022-05-13T14:26:16.000Z` | `2022-05-13` | Cited in *The Influence Agency* article published **June 30, 2022** (corroborates pre-June 30, 2022 upload, not the exact second). |

Live re-verification against TikTok's web pages requires network access and is not performed automatically. Records whose timestamps cannot be decoded or validated remain `unverified`.

## Quick Start (Requires Node.js >= 20.9.0)

1. Create a free Supabase project and run **`database/schema.sql`** in the SQL Editor.
2. Copy `.env.example` to `.env.local` and configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_API_KEY`, and optionally `REQUIRE_ADMIN_FOR_READ` and Upstash Redis credentials.
3. Install, generate lockfile, test, and build:

```bash
npm install
npm test
npm run build
git add package-lock.json && git commit -m "chore: add package-lock.json"
```

For full Termux, Supabase, Upstash, and Vercel deployment instructions (isolated from **VEE TRANSFER**), see **[DEPLOYMENT.md](./DEPLOYMENT.md)**.
