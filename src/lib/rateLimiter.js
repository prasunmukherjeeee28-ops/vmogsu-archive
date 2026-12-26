const DEFAULT_MAX = Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 20;
const DEFAULT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000;

function getRedisConfig(options = {}) {
  const url = (options.redisUrl ?? process.env.UPSTASH_REDIS_REST_URL ?? "").replace(/\\/+$/, "");
  const token = options.redisToken ?? process.env.UPSTASH_REDIS_REST_TOKEN ?? "";
  return url && token ? { url, token } : null;
}

function getSupabaseConfig(options = {}) {
  const url = (options.supabaseUrl ?? process.env.SUPABASE_URL ?? "").replace(/\\/+$/, "");
  const serviceKey = options.supabaseServiceRoleKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return url && serviceKey ? { url, serviceKey } : null;
}

/** Report which shared limiter can be used by this deployment. */
export function getRateLimitBackend() {
  if (getRedisConfig()) return "upstash-redis";
  if (getSupabaseConfig()) return "supabase-postgres";
  return "memory-fallback";
}

/** Whether a shared rate-limit backend is configured. */
export function isSharedRateLimitConfigured() {
  return getRateLimitBackend() !== "memory-fallback";
}

/**
 * Sliding-window in-memory fallback limiter.
 *
 * LIMITATION: On serverless platforms (e.g. Vercel), each cold start or
 * concurrent isolate has its own memory. Prefer Upstash Redis or the
 * Supabase atomic PostgreSQL limiter for global limits.
 */
export function createRateLimiter({ max = DEFAULT_MAX, windowMs = DEFAULT_WINDOW_MS } = {}) {
  const buckets = new Map();

  function cleanup(now) {
    if (buckets.size < 500) return;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) buckets.delete(key);
      else buckets.set(key, fresh);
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

function fallbackResult(fallback, identifier, now) {
  return fallback.check(identifier, now);
}

async function checkUpstashRateLimit({ identifier, max, windowMs, now, fetchFn, redis }) {
  const bucketId = Math.floor(now / windowMs);
  const key = `vmogsu:rl:${String(identifier || "unknown")}:${bucketId}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);

  try {
    const res = await fetchFn(`${redis.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redis.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", key],
        ["PEXPIRE", key, String(windowMs), "NX"],
      ]),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;

    const data = await res.json();
    const count = Number(data?.[0]?.result ?? 0);
    if (!Number.isFinite(count) || count <= 0) return null;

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
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function checkSupabaseRateLimit({ identifier, max, windowMs, fetchFn, supabase }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);

  try {
    const res = await fetchFn(
      `${supabase.url}/rest/v1/rpc/consume_wayback_scan_rate_limit`,
      {
        method: "POST",
        headers: {
          apikey: supabase.serviceKey,
          Authorization: `Bearer ${supabase.serviceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          p_identifier: String(identifier || "unknown"),
          p_max: max,
          p_window_seconds: Math.max(1, Math.ceil(windowMs / 1000)),
        }),
        signal: controller.signal,
        cache: "no-store",
      }
    );
    if (!res.ok) return null;

    const payload = await res.json();
    const result = Array.isArray(payload) ? payload[0] : payload;
    if (typeof result?.allowed !== "boolean") return null;

    const retryAfterSeconds = Math.max(0, Number(result.retry_after_seconds) || 0);
    return {
      allowed: result.allowed,
      remaining: result.allowed ? Math.max(0, max - 1) : 0,
      limit: max,
      retryAfterSeconds,
      backend: "supabase-postgres",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Shared fixed-window rate limiter.
 *
 * Priority: Upstash Redis, Supabase atomic PostgreSQL RPC, then an in-memory
 * fallback. The Supabase RPC is installed by database/wayback_discovery.sql.
 *
 * @param {string} identifier - Client IP or key; only an MD5 digest is stored by PostgreSQL.
 * @param {{
 *   max?: number,
 *   windowMs?: number,
 *   redisUrl?: string,
 *   redisToken?: string,
 *   supabaseUrl?: string,
 *   supabaseServiceRoleKey?: string,
 *   fetchFn?: typeof fetch,
 *   fallback?: ReturnType<typeof createRateLimiter>,
 *   now?: number
 * }} [options]
 */
export async function checkSharedRateLimit(identifier, options = {}) {
  const max = options.max ?? DEFAULT_MAX;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const fetchFn = options.fetchFn || globalThis.fetch;
  const fallback = options.fallback || submitRateLimiter;
  const now = options.now ?? Date.now();

  const redis = getRedisConfig(options);
  if (redis) {
    const result = await checkUpstashRateLimit({ identifier, max, windowMs, now, fetchFn, redis });
    if (result) return result;
  }

  const supabase = getSupabaseConfig(options);
  if (supabase) {
    const result = await checkSupabaseRateLimit({ identifier, max, windowMs, fetchFn, supabase });
    if (result) return result;
  }

  return fallbackResult(fallback, identifier, now);
}

export function getClientIp(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") || "unknown";
}
