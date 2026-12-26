import test from "node:test";
import assert from "node:assert/strict";
import { GET } from "../src/app/api/links/route.js";

const ENV_KEYS = [
  "ADMIN_API_KEY",
  "REQUIRE_ADMIN_FOR_READ",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
];

async function withServerEnvironment(fetchImpl, run) {
  const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;

  process.env.ADMIN_API_KEY = "integration-test-admin-key";
  process.env.REQUIRE_ADMIN_FOR_READ = "true";
  process.env.SUPABASE_URL = "https://mock-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "mock-service-role-key";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  globalThis.fetch = fetchImpl;

  try {
    await run();
  } finally {
    for (const key of ENV_KEYS) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    globalThis.fetch = previousFetch;
  }
}

function jsonResponse(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

test("GET /api/links returns stored TikTok URLs for the authorized archive", async () => {
  const savedUrl = "https://www.tiktok.com/@vmogsurmom/video/7686993124891036941";
  const storedRecord = {
    id: "a2d59ac1-1912-49f6-8f12-ced1c4f4d5a1",
    video_id: "7686993124891036941",
    canonical_url: savedUrl,
    original_url: savedUrl,
    resolved_url: savedUrl,
    creator_username: "vmogsurmom",
    content_type: "video",
    upload_timestamp: null,
    upload_date_ist: null,
    verification_status: "unverified",
    notes: "Test record",
    date_added: "2026-12-26T06:00:00.000Z",
  };

  await withServerEnvironment(async (input, init = {}) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, "/rest/v1/tiktok_links");
    assert.equal(init.method || "GET", "GET");
    return jsonResponse([storedRecord], 200, { "Content-Range": "0-0/1" });
  }, async () => {
    const request = new Request(
      "https://archive.test/api/links?creator=vmogsurmom&mode=all&limit=100&offset=0",
      { headers: { "x-admin-key": "integration-test-admin-key" } }
    );
    const response = await GET(request);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.total, 1);
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].canonical_url, savedUrl);
    assert.equal(body.items[0].resolved_url, savedUrl);
    assert.equal(body.items[0].video_id, "7686993124891036941");
  });
});


test("GET /api/links refuses to disclose archive URLs without the Admin Key", async () => {
  let databaseCalls = 0;

  await withServerEnvironment(async () => {
    databaseCalls += 1;
    return jsonResponse([]);
  }, async () => {
    const response = await GET(new Request(
      "https://archive.test/api/links?creator=vmogsurmom&mode=all"
    ));
    const body = await response.json();

    assert.equal(response.status, 401);
    assert.equal(body.ok, false);
    assert.equal(databaseCalls, 0);
  });
});
