import test from "node:test";
import assert from "node:assert/strict";
import { verifyAdminRequest, verifyReadRequest } from "../src/lib/auth.js";
import { checkSharedRateLimit, createRateLimiter } from "../src/lib/rateLimiter.js";
import {
  isPrivateOrReservedIp,
  resolveAndAssertPublicIp,
  resolveShortTikTokUrl,
} from "../src/lib/tiktokResolver.js";

test("SSRF defense blocks private, loopback, link-local, and cloud metadata IPs", () => {
  const blocked = [
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.5",
    "192.168.1.1",
    "169.254.169.254",
    "0.0.0.0",
    "::1",
    "::ffff:127.0.0.1",
    "fe80::1",
    "fc00::1",
  ];
  for (const ip of blocked) {
    assert.equal(isPrivateOrReservedIp(ip), true, `Expected blocked for ${ip}`);
  }
  assert.equal(isPrivateOrReservedIp("23.200.10.5"), false);
  assert.equal(isPrivateOrReservedIp("104.18.32.7"), false);
});

test("DNS rebinding defense pins to validated public IP and rejects mixed private answers", async () => {
  const pinned = await resolveAndAssertPublicIp("vm.tiktok.com", async () => [
    { address: "104.18.32.7", family: 4 },
  ]);
  assert.deepEqual(pinned, { address: "104.18.32.7", family: 4 });

  await assert.rejects(
    () =>
      resolveAndAssertPublicIp("vm.tiktok.com", async () => [
        { address: "104.18.32.7", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ]),
    /Blocked non-public IP/i
  );
});

test("Short URL resolver blocks redirects to non-TikTok hosts and cancels response bodies", async () => {
  let bodyCanceled = false;
  const mockFetch = async () => ({
    status: 302,
    headers: new Headers({ location: "http://169.254.169.254/latest/meta-data/" }),
    body: {
      async cancel() {
        bodyCanceled = true;
      },
    },
  });
  const mockLookup = async () => [{ address: "104.18.32.7", family: 4 }];

  const res = await resolveShortTikTokUrl("https://vm.tiktok.com/ZM8evil/", {
    fetchFn: mockFetch,
    lookupFn: mockLookup,
  });

  assert.equal(res.ok, false);
  assert.match(res.error, /blocked|not an allowed/i);
  assert.equal(bodyCanceled, true);
});

test("In-memory fallback rate limiter blocks requests exceeding window quota", () => {
  const limiter = createRateLimiter({ max: 2, windowMs: 1000 });
  assert.equal(limiter.check("1.2.3.4", 0).allowed, true);
  assert.equal(limiter.check("1.2.3.4", 100).allowed, true);
  assert.equal(limiter.check("1.2.3.4", 200).allowed, false);
  assert.equal(limiter.check("1.2.3.4", 1200).allowed, true);
});

test("Shared Upstash Redis rate limiter uses atomic pipeline and falls back cleanly on failure", async () => {
  const okFetch = async () => ({
    ok: true,
    async json() {
      return [{ result: 3 }, { result: 1 }];
    },
  });

  const denied = await checkSharedRateLimit("1.2.3.4", {
    max: 2,
    windowMs: 60000,
    redisUrl: "https://example-redis.upstash.io",
    redisToken: "test-token",
    fetchFn: okFetch,
    now: 120000,
  });
  assert.equal(denied.allowed, false);
  assert.equal(denied.backend, "upstash-redis");
  assert.equal(denied.remaining, 0);

  const fallback = createRateLimiter({ max: 2, windowMs: 60000 });
  const fbRes = await checkSharedRateLimit("1.2.3.4", {
    max: 2,
    windowMs: 60000,
    redisUrl: "https://example-redis.upstash.io",
    redisToken: "test-token",
    fetchFn: async () => {
      throw new Error("Redis unreachable");
    },
    fallback,
    now: 120000,
  });
  assert.equal(fbRes.allowed, true);
  assert.equal(fbRes.backend, "memory-fallback");
});

test("Admin request verifier enforces constant-time key match and optional read protection", () => {
  const reqOk = new Request("https://example.com/api/links", {
    headers: { "x-admin-key": "super-secret-key-123" },
  });
  const reqBad = new Request("https://example.com/api/links", {
    headers: { "x-admin-key": "wrong-key-123" },
  });
  const reqNone = new Request("https://example.com/api/links");

  assert.equal(verifyAdminRequest(reqOk, "super-secret-key-123").authorized, true);
  assert.equal(verifyAdminRequest(reqBad, "super-secret-key-123").authorized, false);
  assert.equal(verifyAdminRequest(reqNone, "super-secret-key-123").authorized, false);
  assert.equal(verifyAdminRequest(reqOk, "").configured, false);

  const prev = process.env.REQUIRE_ADMIN_FOR_READ;
  const prevKey = process.env.ADMIN_API_KEY;
  try {
    process.env.REQUIRE_ADMIN_FOR_READ = "false";
    assert.equal(verifyReadRequest(reqNone).authorized, true);

    process.env.REQUIRE_ADMIN_FOR_READ = "true";
    process.env.ADMIN_API_KEY = "super-secret-key-123";
    assert.equal(verifyReadRequest(reqNone).authorized, false);
    assert.equal(verifyReadRequest(reqOk).authorized, true);
  } finally {
    process.env.REQUIRE_ADMIN_FOR_READ = prev;
    process.env.ADMIN_API_KEY = prevKey;
  }
});
