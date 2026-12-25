# VMOGSU ARCHIVE — Termux, Supabase, Upstash & Vercel Deployment Guide

This guide deploys **VMOGSU ARCHIVE** as a **completely separate Vercel project** so it will never interfere with your existing **VEE TRANSFER** project.

**Prerequisites:** Node.js **`>=20.9.0`** (required by Next.js 16.5.3), npm, Git, and a free Supabase account (plus an optional free Upstash Redis account for shared rate limiting).

---

## 1. Free-Tier Supabase Database Setup

1. Sign in at [supabase.com](https://supabase.com) and create a **new free-tier project** (e.g., `vmogsu-archive`).
2. Wait for the database to finish provisioning (~1 minute).
3. Open **SQL Editor → New Query**.
4. Copy the entire contents of `database/schema.sql`, paste it, and click **Run**.
   - Creates `public.creators` (seeded with `@vmogsurmom` / `Humble mogger`), `public.tiktok_links`, indexes, and locks down Row Level Security (RLS).
5. Go to **Project Settings → API** and copy:
   - **Project URL** (`SUPABASE_URL`)
   - **`service_role` secret key** (`SUPABASE_SERVICE_ROLE_KEY`) — **strictly server-side; never expose via `NEXT_PUBLIC_`.**

---

## 2. Optional Free-Tier Upstash Redis Rate Limiting

For globally consistent rate limiting across all Vercel serverless cold starts:

1. Sign in at [upstash.com](https://upstash.com) and create a **free Redis database**.
2. In the database details page, copy:
   - **UPSTASH_REDIS_REST_URL**
   - **UPSTASH_REDIS_REST_TOKEN**
3. If omitted, `POST /api/links` automatically falls back to an in-memory sliding-window limiter (single warm instance only). Check active mode anytime at `GET /api/health` (`rateLimitBackend`).

---

## 3. Exact Termux Setup Commands

```bash
# Update Termux packages and install Node.js LTS (>=20.9.0), git, unzip, openssl
pkg update -y && pkg upgrade -y
pkg install -y nodejs-lts git unzip openssl-tool

# Verify Node.js is >= 20.9.0
node -v

# Move into a separate folder from VEE TRANSFER
mkdir -p ~/projects
cd ~/projects

# Unzip the final archive (adjust path if saved elsewhere)
unzip ~/storage/downloads/vmogsu-archive-final.zip -d vmogsu-archive
cd vmogsu-archive

# Generate a strong ADMIN_API_KEY
openssl rand -hex 24

# Create local environment file
cp .env.example .env.local
nano .env.local
```

Inside `.env.local`, configure:

```env
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
ADMIN_API_KEY=PASTE_YOUR_OPENSSL_RANDOM_KEY

# Set to "true" for personal-only private access (locks all GET endpoints too).
# Leave "false" for public read-only browsing with locked mutations.
REQUIRE_ADMIN_FOR_READ=true

DEFAULT_CREATOR_USERNAME=vmogsurmom

# Optional: Shared production rate limiting (Upstash Redis free tier)
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=

RATE_LIMIT_MAX_REQUESTS=20
RATE_LIMIT_WINDOW_MS=60000
```

Save and exit (`Ctrl+O`, `Enter`, `Ctrl+X`).

---

## 4. Install, Generate Lockfile, Test & Build Locally

```bash
npm install
npm test
npm run build
git add package-lock.json && git commit -m "chore: add package-lock.json"
npm run start
```

After `package-lock.json` is committed, CI and fresh installs should use:

```bash
npm ci
npm test
npm run build
```

Verify locally at `http://localhost:3000` and check `http://localhost:3000/api/health`.

---

## 5. Deploy as a Separate Vercel Project

Make sure you are inside `~/projects/vmogsu-archive` (NOT your VEE TRANSFER folder).

### Option A — Vercel CLI (from Termux)

```bash
npm install -g vercel
vercel login

# Create a brand-new separate project named vmogsu-archive
vercel --name vmogsu-archive

# Required server-side environment variables
vercel env add SUPABASE_URL production
vercel env add SUPABASE_SERVICE_ROLE_KEY production
vercel env add ADMIN_API_KEY production
vercel env add REQUIRE_ADMIN_FOR_READ production
vercel env add DEFAULT_CREATOR_USERNAME production

# Optional: Upstash Redis shared rate limiting
vercel env add UPSTASH_REDIS_REST_URL production
vercel env add UPSTASH_REDIS_REST_TOKEN production

# Deploy to production
vercel --prod
```

When prompted *"Link to existing project?"*, answer **No (`N`)** so Vercel creates a new project completely isolated from **VEE TRANSFER**.

### Option B — GitHub → Vercel Dashboard

1. Create a **new private GitHub repository** named `vmogsu-archive`.
2. Push this folder (including `package-lock.json`).
3. In Vercel → **Add New → Project**, import `vmogsu-archive`.
4. Add the environment variables above (set `REQUIRE_ADMIN_FOR_READ=true` for private access, and optional Upstash Redis vars).
5. Click **Deploy**.

---

## 6. Installing as a PWA & Android Share Sheet

1. Open your deployed HTTPS Vercel URL in **Chrome on Android**.
2. Tap **Install App** in the header (or Chrome menu → **Add to Home screen / Install app**).
3. On supported Android Chromium builds, sharing a public TikTok link from TikTok will show **VMOGSU ARCHIVE** in the Android share sheet and open `/?shared=...` with the link prefilled.
4. Fallback: copy the link in TikTok and tap the **Paste** button inside **Add TikTok Links**.

---

## 7. Production Testing Checklist

- [ ] `GET /api/health` returns `databaseConfigured: true`, `adminKeyConfigured: true`, expected `readProtectionEnabled`, and expected `rateLimitBackend` (`upstash-redis` or `memory-fallback`).
- [ ] Unauthenticated `POST /api/links` returns `401 Unauthorized`.
- [ ] If `REQUIRE_ADMIN_FOR_READ=true`, unauthenticated `GET /api/links`, `GET /api/dashboard`, `GET /api/creators`, and `GET /api/export` return `401 Unauthorized`.
- [ ] Submitting a valid TikTok URL with `ADMIN_API_KEY` succeeds and shows decoded IST date/time.
- [ ] Re-submitting the same URL is flagged as `Duplicate`.
- [ ] Submitting a shortened `vm.tiktok.com` URL displays/copies/exports **`resolved_url || original_url`** while keeping `Submitted: <original_url>` as reference.
- [ ] Submitting an invalid URL (e.g., `https://evil.com/test`) is rejected.
- [ ] Pagination (`Previous` / `Next`) works and **Export TXT** returns all matching rows (`X-Exported-Count` header matches total).
- [ ] Existing **VEE TRANSFER** project on Vercel is untouched.
