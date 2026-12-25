import test from "node:test";
import assert from "node:assert/strict";
import { submitLinksBatch } from "../src/lib/archiveService.js";

function makeMemoryRepo() {
  const rows = [];
  let seq = 1;
  return {
    rows,
    async findDuplicate({ videoId, canonicalUrl }) {
      return (
        rows.find(
          (r) =>
            (videoId && r.video_id === videoId) ||
            (canonicalUrl && r.canonical_url === canonicalUrl)
        ) || null
      );
    },
    async insertLink(record) {
      const saved = { id: `00000000-0000-4000-8000-${String(seq++).padStart(12, "0")}`, ...record };
      rows.push(saved);
      return saved;
    },
  };
}

function makeSnowflakeId(unixSeconds, low = 99n) {
  return ((BigInt(unixSeconds) << 32n) | low).toString();
}

test("4. Duplicate submissions are prevented both in-batch and against existing DB rows", async () => {
  const repo = makeMemoryRepo();
  const nowMs = Date.parse("2026-12-25T15:00:00Z");
  const vid = makeSnowflakeId(Math.floor(Date.parse("2026-12-25T10:00:00Z") / 1000));
  const url = `https://www.tiktok.com/@vmogsurmom/video/${vid}`;

  const first = await submitLinksBatch({
    urls: [url, `${url}?sender_device=pc`],
    creatorUsername: "vmogsurmom",
    repo,
    nowMs,
  });

  assert.equal(first.ok, true);
  assert.equal(first.summary.added, 1);
  assert.equal(repo.rows.length, 1);

  const second = await submitLinksBatch({
    urls: [url],
    creatorUsername: "vmogsurmom",
    repo,
    nowMs,
  });

  assert.equal(second.ok, true);
  assert.equal(second.summary.added, 0);
  assert.equal(second.summary.duplicates, 1);
  assert.equal(repo.rows.length, 1);
});

test("10. Unresolved shortened TikTok URL is saved as an unverified record without inventing a date", async () => {
  const repo = makeMemoryRepo();
  const nowMs = Date.parse("2026-12-25T15:00:00Z");
  const failingResolver = async () => ({
    ok: false,
    resolvedUrl: null,
    parsed: null,
    hops: 1,
    error: "Shortened URL returned HTTP 403 without redirecting.",
  });

  const outcome = await submitLinksBatch({
    urls: ["https://vm.tiktok.com/ZM8unverified/"],
    creatorUsername: "vmogsurmom",
    repo,
    resolver: failingResolver,
    nowMs,
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.summary.added, 1);
  assert.equal(outcome.summary.unverified, 1);
  assert.equal(repo.rows.length, 1);
  assert.equal(repo.rows[0].verification_status, "unverified");
  assert.equal(repo.rows[0].upload_timestamp, null);
  assert.equal(repo.rows[0].upload_date_ist, null);
  assert.equal(repo.rows[0].video_id, null);
});

test("Resolved shortened TikTok URL extracts creator, video ID, and IST date", async () => {
  const repo = makeMemoryRepo();
  const nowMs = Date.parse("2026-12-25T15:00:00Z");
  const vid = makeSnowflakeId(Math.floor(Date.parse("2026-12-25T12:00:00Z") / 1000));
  const resolvedUrl = `https://www.tiktok.com/@vmogsurmom/video/${vid}`;

  const mockResolver = async () => ({
    ok: true,
    resolvedUrl,
    hops: 1,
    parsed: {
      valid: true,
      isShortUrl: false,
      normalizedUrl: resolvedUrl,
      canonicalUrl: resolvedUrl,
      hostname: "www.tiktok.com",
      username: "vmogsurmom",
      contentType: "video",
      videoId: vid,
      error: null,
    },
    error: null,
  });

  const outcome = await submitLinksBatch({
    urls: ["https://vm.tiktok.com/ZM8resolved/"],
    creatorUsername: "vmogsurmom",
    repo,
    resolver: mockResolver,
    nowMs,
  });

  assert.equal(outcome.ok, true);
  assert.equal(outcome.summary.added, 1);
  assert.equal(outcome.summary.unverified, 0);
  assert.equal(repo.rows[0].video_id, vid);
  assert.equal(repo.rows[0].upload_date_ist, "2026-12-25");
  assert.equal(repo.rows[0].verification_status, "decoded_snowflake");
});

test("Pagination: queryAllLinks fetches every page beyond batch limit without silent truncation", async () => {
  const { supabaseRepository } = await import("../src/lib/db.js");
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const prevFetch = globalThis.fetch;

  const dataset = Array.from({ length: 1200 }, (_, i) => ({
    id: `row-${i}`,
    resolved_url: `https://www.tiktok.com/@vmogsurmom/video/${7450000000000000000n + BigInt(i)}`,
  }));

  let calls = 0;
  process.env.SUPABASE_URL = "https://mock.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "mock-service-key";
  globalThis.fetch = async (url) => {
    calls += 1;
    const parsed = new URL(url);
    const limit = Number(parsed.searchParams.get("limit")) || 500;
    const offset = Number(parsed.searchParams.get("offset")) || 0;
    const slice = dataset.slice(offset, offset + limit);
    return {
      ok: true,
      headers: new Headers({
        "content-range": `${offset}-${offset + slice.length - 1}/${dataset.length}`,
      }),
      async json() {
        return slice;
      },
    };
  };

  try {
    const page1 = await supabaseRepository.queryLinks({ creator: "vmogsurmom", limit: 500, offset: 0 });
    assert.equal(page1.items.length, 500);
    assert.equal(page1.total, 1200);
    assert.equal(page1.hasMore, true);

    calls = 0;
    const all = await supabaseRepository.queryAllLinks({ creator: "vmogsurmom", batchSize: 500 });
    assert.equal(calls, 3);
    assert.equal(all.total, 1200);
    assert.equal(all.items.length, 1200);
    assert.equal(all.items[0].id, "row-0");
    assert.equal(all.items[1199].id, "row-1199");
  } finally {
    process.env.SUPABASE_URL = prevUrl;
    process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
    globalThis.fetch = prevFetch;
  }
});
