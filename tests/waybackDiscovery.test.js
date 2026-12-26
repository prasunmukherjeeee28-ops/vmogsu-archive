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
