# CHANGELOG — VMOGSU ARCHIVE

## v1.1.0 (Audit Fixes)

### 1. Short-Link Output (`resolved_url || original_url`)
- Updated `src/components/ResultsList.js` to display, open, and copy `item.resolved_url || item.original_url`, while still showing `Submitted: <original_url>` as a subtle reference when they differ.
- Updated `src/components/DashboardStats.js` and `src/lib/db.js` (`getDashboardStats`) to select, display, link, and copy `resolved_url || original_url` in **Latest Added Links**.
- Updated `handleCopyAll()` in `src/app/page.js` to copy `resolved_url || original_url`.
- Updated `src/app/api/export/route.js` to export `resolved_url || original_url` in `.txt` downloads.
- Updated `src/components/AddLinksPanel.js` submission summary to prefer `record.resolved_url`.

### 2. Next.js 16 & React 19 Upgrade
- Upgraded `package.json`:
  - `next`: `14.2.35` → **`16.5.3`** (latest stable, non-canary)
  - `react`: `18.3.1` → **`19.3.1`** (latest stable)
  - `react-dom`: `18.3.1` → **`19.3.1`** (latest stable)
  - `engines.node`: `>=18.17.0` → **`>=20.9.0`** (required by Next.js 16)
- Removed deprecated `next lint` script from `package.json`.
- Migrated dynamic route handler `src/app/api/links/[id]/route.js` (`GET` and `DELETE`) to Next.js 16 asynchronous `const { id } = await params;`.

### 3. Submission & Read Security
- Protected `POST /api/links` with `verifyAdminRequest(request)` (`x-admin-key` or `Authorization: Bearer`) to prevent unauthorized archive pollution and SSRF resolver abuse.
- Updated `src/components/AddLinksPanel.js` and `src/app/page.js` to send `x-admin-key`, prompt `AdminAuthModal` when unlocked, and recover cleanly on `401`.
- Added optional `REQUIRE_ADMIN_FOR_READ=true` flag (`verifyReadRequest()` in `src/lib/auth.js`) across `GET /api/dashboard`, `GET /api/creators`, `GET /api/links`, `GET /api/links/[id]`, and `GET /api/export`. Default remains `false` (public read-only view, all mutations locked).
- Switched Export TXT in `src/app/page.js` to authenticated `fetch()` + Blob download so it passes `x-admin-key` when `REQUIRE_ADMIN_FOR_READ=true`.
- Added `readProtectionEnabled` and `rateLimitBackend` to `GET /api/health`.

### 4. Shared Production Rate Limiting
- Upgraded `src/lib/rateLimiter.js` with `checkSharedRateLimit()`, supporting the **Upstash Redis REST API** (free tier, zero extra dependencies) via atomic `INCR` + `PEXPIRE` pipeline when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set.
- Falls back gracefully to the in-memory sliding-window limiter when Redis env vars are absent or unreachable, returning `backend: "upstash-redis" | "memory-fallback"` and exposing `X-RateLimit-Backend`.
- Documented single-instance serverless limitations of the in-memory fallback in `.env.example` and `README.md`.

### 5. Short-Link Resolver Hardening
- Updated `src/lib/tiktokResolver.js` to prevent **DNS rebinding (TOCTOU)**: resolves each hop's DNS once via `resolveAndAssertPublicIp()`, verifies EVERY returned IP address is public, and pins Node's `https.request` TCP connect to the validated IP using a custom `lookup` callback while preserving TLS SNI (`servername`) and `Host` verification.
- Immediately discards/destroys HTTP response bodies and sockets after headers (`res.resume(); res.destroy(); req.destroy();`) and calls `response.body.cancel()` in the injected `fetchFn` path.
- Enforced an **overall deadline timeout** across DNS lookup + TCP/TLS + redirect hops so slow tarpits cannot hang serverless functions.
- Preserved strict TikTok hostname allowlisting.

### 6. Real Public TikTok URL Timestamp Tests
- Added real publicly cited TikTok video URLs to `tests/timestampDecoder.test.js`:
  - `https://www.tiktok.com/@bellapoarch/video/6862153058223197445` → `2020-08-18T02:58:33.000Z` (`2020-08-18` IST; documented as Aug 17, 2020 US time).
  - `https://www.tiktok.com/@charlidamelio/video/7109611188123651370` → `2022-06-15T23:22:29.000Z` (`2022-06-16` IST).
  - `https://www.tiktok.com/@zachking/video/7097227198926703918` → `2022-05-13T14:26:16.000Z` (`2022-05-13` IST).
- Added tests for DNS rebinding pinning, response-body cancellation, Upstash Redis rate limiting/fallback, and `verifyReadRequest`.

### 7. Preserved Features & Design
- Dark cinematic UI, glass cards, PWA manifest/icons, service worker, Android Web Share Target (`/share-target`), IST date/month/range search, creator manager, Supabase SQL schema, and bulk operations remain intact.
