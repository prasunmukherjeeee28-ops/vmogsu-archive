import test from "node:test";
import assert from "node:assert/strict";
import {
  checkSharedRateLimit,
  createRateLimiter,
  getRateLimitBackend,
} from "../src/lib/rateLimiter.js";

async function withSupabaseConfig(run) {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const previousRedisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const previousRedisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  process.env.SUPABASE_URL = "https://rate-limit-test.supabase.co/";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  try {
    await run();
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
    if (previousRedisUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = previousRedisUrl;
    if (previousRedisToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = previousRedisToken;
  }
}

test("Supabase PostgreSQL is selected as the shared limiter when Redis is not configured", async () => {
  await withSupabaseConfig(async () => {
    assert.equal(getRateLimitBackend(), "supabase-postgres");
    let requestUrl = "";
    let requestBody;

    const result = await checkSharedRateLimit("203.0.113.10", {
      max: 1,
      windowMs: 60 * 60 * 1000,
      fallback: createRateLimiter({ max: 1, windowMs: 60 * 60 * 1000 }),
      fetchFn: async (url, init) => {
        requestUrl = url;
        requestBody = JSON.parse(init.body);
        return new Response(JSON.stringify([
          { allowed: true, retry_after_seconds: 0 },
        ]), { status: 200 });
      },
    });

    assert.equal(
      requestUrl,
      "https://rate-limit-test.supabase.co/rest/v1/rpc/consume_wayback_scan_rate_limit"
    );
    assert.deepEqual(requestBody, {
      p_identifier: "203.0.113.10",
      p_max: 1,
      p_window_seconds: 3600,
    });
    assert.equal(result.allowed, true);
    assert.equal(result.backend, "supabase-postgres");
  });
});

test("Supabase PostgreSQL blocks a second scan and returns its retry interval", async () => {
  await withSupabaseConfig(async () => {
    const result = await checkSharedRateLimit("203.0.113.11", {
      max: 1,
      windowMs: 60 * 60 * 1000,
      fetchFn: async () => new Response(JSON.stringify([
        { allowed: false, retry_after_seconds: 847 },
      ]), { status: 200 }),
    });

    assert.equal(result.allowed, false);
    assert.equal(result.retryAfterSeconds, 847);
    assert.equal(result.backend, "supabase-postgres");
  });
});

test("unavailable Supabase limiter falls back to the local limiter without crashing", async () => {
  await withSupabaseConfig(async () => {
    const fallback = createRateLimiter({ max: 1, windowMs: 60 * 60 * 1000 });
    const result = await checkSharedRateLimit("203.0.113.12", {
      max: 1,
      windowMs: 60 * 60 * 1000,
      fallback,
      fetchFn: async () => new Response("database unavailable", { status: 503 }),
    });

    assert.equal(result.allowed, true);
    assert.equal(result.backend, "memory-fallback");
  });
});
