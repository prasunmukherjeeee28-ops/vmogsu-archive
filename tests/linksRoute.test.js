import test from "node:test";
import assert from "node:assert/strict";
import { GET, POST } from "../src/app/api/links/route.js";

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

test("POST /api/links stores a submitted TikTok URL and returns the saved URL", async () => {
  const submittedUrl = "https://www.tiktok.com/@vmogsurmom/video/7686993124891036941";
  const insertedRows = [];
  const requests = [];

  await withServerEnvironment(async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method || "GET";
    requests.push({ pathname: url.pathname, method });

    if (url.pathname.endsWith("/rpc/consume_wayback_scan_rate_limit")) {
      return jsonResponse([{ allowed: true, retry_after_seconds: 0 }]);
    }

    if (url.pathname === "/rest/v1/tiktok_links" && method === "GET") {
      return jsonResponse([]);
    }

    if (url.pathname === "/rest/v1/tiktok_links" && method === "POST") {
      const record = JSON.parse(init.body);
      insertedRows.push(record);
      return jsonResponse([{
        id: "b3d69ac1-2912-49f6-8f12-ced1c4f4d5a2",
        ...record,
      }], 201);
    }

    throw new Error(`Unexpected mocked request: ${method} ${url.pathname}`);
  }, async () => {
    const request = new Request("https://archive.test/api/links", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-admin-key": "integration-test-admin-key",
        "x-forwarded-for": "203.0.113.44",
      },
      body: JSON.stringify({
        urls: [submittedUrl],
        creatorUsername: "vmogsurmom",
      }),
    });

    const response = await POST(request);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.summary.total, 1);
    assert.equal(body.summary.added, 1);
    assert.equal(body.summary.invalid, 0);
    assert.equal(body.results.length, 1);
    assert.equal(body.results[0].status, "added");
    assert.equal(body.results[0].record.canonical_url, submittedUrl);
    assert.equal(body.results[0].record.resolved_url, submittedUrl);

    assert.equal(insertedRows.length, 1);
    assert.equal(insertedRows[0].canonical_url, submittedUrl);
    assert.equal(
      requests.some((item) => item.pathname === "/rest/v1/tiktok_links" && item.method === "POST"),
      true
    );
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
