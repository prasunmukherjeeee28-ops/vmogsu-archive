import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWaybackCdxUrl,
  parseWaybackCdxRows,
} from "../src/lib/waybackDiscovery.js";

test("CDX query is limited to one creator's public TikTok video URL pattern", () => {
  const url = new URL(buildWaybackCdxUrl("@Vmogsurmom", 500));
  assert.equal(
    url.searchParams.get("url"),
    "https://www.tiktok.com/@vmogsurmom/video/*"
  );
  assert.equal(url.searchParams.get("output"), "json");
  assert.equal(url.searchParams.get("collapse"), "urlkey");
  assert.equal(url.searchParams.get("limit"), "100");
  assert.deepEqual(url.searchParams.getAll("filter"), [
    "statuscode:200",
    "mimetype:text/html",
  ]);
});

test("invalid creator usernames are rejected before any request is built", () => {
  assert.throws(() => buildWaybackCdxUrl("https://evil.example/@vmogsurmom"));
});

test("CDX parser accepts only matching public video URLs and deduplicates them", () => {
  const rows = [
    ["timestamp", "original", "statuscode", "mimetype"],
    [
      "20261119120859",
      "https://www.tiktok.com/@vmogsurmom/video/7686993124891036941",
      "200",
      "text/html",
    ],
    [
      "20261120101010",
      "https://www.tiktok.com/@vmogsurmom/video/7686993124891036941?lang=en",
      "200",
      "text/html",
    ],
    [
      "20261119120859",
      "https://www.tiktok.com/@someoneelse/video/7686993124891036941",
      "200",
      "text/html",
    ],
    [
      "20261119120859",
      "https://www.tiktok.com/@vmogsurmom/photo/7686993124891036941",
      "200",
      "text/html",
    ],
    [
      "20261119120859",
      "https://example.com/@vmogsurmom/video/7686993124891036941",
      "200",
      "text/html",
    ],
    [
      "not-a-timestamp",
      "https://www.tiktok.com/@vmogsurmom/video/7686993124891036942",
      "200",
      "text/html",
    ],
    [
      "20261119120859",
      "https://www.tiktok.com/@vmogsurmom/video/7686993124891036943",
      "404",
      "text/html",
    ],
  ];

  const candidates = parseWaybackCdxRows(rows, "vmogsurmom");
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].video_id, "7686993124891036941");
  assert.equal(candidates[0].capture_timestamp, "20261119120859");
  assert.equal(candidates[0].review_status, "pending");
  assert.equal(candidates[0].source, "wayback_cdx");
});

test("CDX parser returns no candidates for malformed payloads", () => {
  assert.deepEqual(parseWaybackCdxRows("not json", "vmogsurmom"), []);
  assert.deepEqual(parseWaybackCdxRows([], "not-a-valid-username"), []);
});

import {
  scanWaybackCreator,
  waybackRepository,
} from "../src/lib/waybackRepository.js";

function withDatabaseConfig(run) {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  return Promise.resolve()
    .then(run)
    .finally(() => {
      if (previousUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = previousUrl;
      if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
    });
}

test("Wayback scan stops on HTTP 429 and preserves Retry-After without retrying", async () => {
  await withDatabaseConfig(async () => {
    let calls = 0;
    await assert.rejects(
      scanWaybackCreator("vmogsurmom", {
        fetchFn: async () => {
          calls += 1;
          return new Response("rate limited", {
            status: 429,
            headers: { "retry-after": "3600" },
          });
        },
      }),
      (error) => error.status === 429 && error.retryAfter === "3600"
    );
    assert.equal(calls, 1);
  });
});

test("Wayback scan does not retry non-success HTTP responses", async () => {
  await withDatabaseConfig(async () => {
    let calls = 0;
    await assert.rejects(
      scanWaybackCreator("vmogsurmom", {
        fetchFn: async () => {
          calls += 1;
          return new Response("temporarily unavailable", { status: 503 });
        },
      }),
      (error) => error.status === 502
    );
    assert.equal(calls, 1);
  });
});

test("Wayback scan rejects non-JSON CDX responses without retrying", async () => {
  await withDatabaseConfig(async () => {
    let calls = 0;
    await assert.rejects(
      scanWaybackCreator("vmogsurmom", {
        fetchFn: async () => {
          calls += 1;
          return new Response("<html>blocked</html>", { status: 200 });
        },
      }),
      (error) => error.status === 502 && /non-JSON/.test(error.message)
    );
    assert.equal(calls, 1);
  });
});

test("Wayback scan returns an empty result without making a database write", async () => {
  await withDatabaseConfig(async () => {
    const result = await scanWaybackCreator("vmogsurmom", {
      fetchFn: async () => new Response(JSON.stringify([
        ["timestamp", "original", "statuscode", "mimetype"],
      ]), { status: 200 }),
    });
    assert.equal(result.found, 0);
    assert.equal(result.newlyQueued, 0);
    assert.deepEqual(result.candidates, []);
  });
});

test("Wayback scan queues only parsed candidates and reports inserted count", async () => {
  await withDatabaseConfig(async () => {
    const originalUpsert = waybackRepository.upsertCandidates;
    let savedCandidates = [];
    waybackRepository.upsertCandidates = async (candidates) => {
      savedCandidates = candidates;
      return candidates.length;
    };
    try {
      const result = await scanWaybackCreator("vmogsurmom", {
        fetchFn: async () => new Response(JSON.stringify([
          ["timestamp", "original", "statuscode", "mimetype"],
          [
            "20261119120859",
            "https://www.tiktok.com/@vmogsurmom/video/7686993124891036941",
            "200",
            "text/html",
          ],
          [
            "20261119120859",
            "https://www.tiktok.com/@othercreator/video/7686993124891036942",
            "200",
            "text/html",
          ],
        ]), { status: 200 }),
      });
      assert.equal(result.found, 1);
      assert.equal(result.newlyQueued, 1);
      assert.equal(savedCandidates.length, 1);
      assert.equal(
        savedCandidates[0].canonical_url,
        "https://www.tiktok.com/@vmogsurmom/video/7686993124891036941"
      );
    } finally {
      waybackRepository.upsertCandidates = originalUpsert;
    }
  });
});

