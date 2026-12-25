const DEFAULT_MAX = Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 20;
const DEFAULT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000;

/**
 * Check whether shared Upstash Redis REST rate limiting is configured.
 */
export function isSharedRateLimitConfigured() {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  );
}

/**
 * Sliding-window in-memory fallback limiter.
 *
 * LIMITATION: On serverless platforms (e.g. Vercel), each cold start or
 * concurrent isolate has its own memory. For strict global rate limiting across
 * all instances, configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.
 */
export function createRateLimiter({ max = DEFAULT_MAX, windowMs = DEFAULT_WINDOW_MS } = {}) {
  const buckets = new Map();

  function cleanup(now) {
    if (buckets.size < 500) return;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
  }

  return {
    check(identifier, now = Date.now()) {
      const key = String(identifier || "unknown");
      cleanup(now);
      const timestamps = (buckets.get(key) || []).filter((t) => now - t < windowMs);
      if (timestamps.length >= max) {
        const retryAfterMs = Math.max(0, windowMs - (now - timestamps[0]));
        return {
          allowed: false,
          remaining: 0,
          limit: max,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
          backend: "memory-fallback",
        };
      }
      timestamps.push(now);
      buckets.set(key, timestamps);
      return {
        allowed: true,
        remaining: Math.max(0, max - timestamps.length),
        limit: max,
        retryAfterSeconds: 0,
        backend: "memory-fallback",
      };
    },
    reset() {
      buckets.clear();
    },
  };
}

export const submitRateLimiter = createRateLimiter({
  max: DEFAULT_MAX,
  windowMs: DEFAULT_WINDOW_MS,
});

/**
 * Shared production rate limiter backed by Upstash Redis REST API (free tier,
 * zero extra dependencies). Falls back gracefully to in-memory limiting if
 * Upstash environment variables are not configured or temporarily unreachable.
 *
 * @param {string} identifier - Client IP or key
 * @param {{
 *   max?: number,
 *   windowMs?: number,
 *   redisUrl?: string,
 *   redisToken?: string,
 *   fetchFn?: typeof fetch,
 *   fallback?: ReturnType<typeof createRateLimiter>,
 *   now?: number
 * }} [options]
 */
export async function checkSharedRateLimit(identifier, options = {}) {
  const max = options.max ?? DEFAULT_MAX;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const redisUrl = (options.redisUrl ?? process.env.UPSTASH_REDIS_REST_URL ?? "").replace(/\/+$/, "");
  const redisToken = options.redisToken ?? process.env.UPSTASH_REDIS_REST_TOKEN ?? "";
  const fetchFn = options.fetchFn || globalThis.fetch;
  const fallback = options.fallback || submitRateLimiter;
  const now = options.now ?? Date.now();

  if (!redisUrl || !redisToken) {
    return fallback.check(identifier, now);
  }

  const bucketId = Math.floor(now / windowMs);
  const key = `vmogsu:rl:${String(identifier || "unknown")}:${bucketId}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);

  try {
    const res = await fetchFn(`${redisUrl}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redisToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", key],
        ["PEXPIRE", key, String(windowMs), "NX"],
      ]),
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) {
      return fallback.check(identifier, now);
    }

    const data = await res.json();
    const count = Number(data?.[0]?.result ?? 0);
    if (!Number.isFinite(count) || count <= 0) {
      return fallback.check(identifier, now);
    }

    const allowed = count <= max;
    const windowEndMs = (bucketId + 1) * windowMs;
    const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil((windowEndMs - now) / 1000));

    return {
      allowed,
      remaining: Math.max(0, max - count),
      limit: max,
      retryAfterSeconds,
      backend: "upstash-redis",
    };
  } catch {
    return fallback.check(identifier, now);
  } finally {
    clearTimeout(timer);
  }
}

export function getClientIp(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") || "unknown";
}
