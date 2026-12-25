import dns from "node:dns/promises";
import https from "node:https";
import net from "node:net";
import { MAX_REDIRECT_HOPS, RESOLVE_TIMEOUT_MS } from "./constants.js";
import { ALL_ALLOWED_TIKTOK_HOSTS, parseTikTokUrl } from "./urlValidator.js";

/**
 * Determine whether an IPv4 or IPv6 address belongs to a private, loopback,
 * link-local, multicast, or reserved range (SSRF defense).
 * @param {string} ip
 * @returns {boolean}
 */
export function isPrivateOrReservedIp(ip) {
  if (!ip || typeof ip !== "string") return true;
  const family = net.isIP(ip);
  if (family === 4) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // loopback 127.0.0.0/8
    if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (family === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    // IPv4-mapped IPv6 address (e.g. ::ffff:127.0.0.1)
    if (lower.startsWith("::ffff:")) {
      return isPrivateOrReservedIp(lower.slice(7));
    }
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // unique local fc00::/7
    if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) {
      return true; // link-local fe80::/10
    }
    if (lower.startsWith("ff")) return true; // multicast
    return false;
  }

  return true;
}

/**
 * Resolve a hostname once, assert EVERY returned IP address is public,
 * and return the first validated IP record so the outbound connection can
 * pin to it (preventing DNS rebinding / TOCTOU).
 *
 * @param {string} hostname
 * @param {typeof dns.lookup} [lookupFn]
 * @returns {Promise<{ address: string, family: number }>}
 */
export async function resolveAndAssertPublicIp(hostname, lookupFn = dns.lookup) {
  const lowerHost = hostname.toLowerCase();
  if (!ALL_ALLOWED_TIKTOK_HOSTS.has(lowerHost)) {
    throw new Error(`Disallowed host "${hostname}".`);
  }
  const records = await lookupFn(lowerHost, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error(`DNS lookup returned no addresses for "${hostname}".`);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(`Blocked non-public IP resolution (${rec.address}) for "${hostname}".`);
    }
  }
  return {
    address: records[0].address,
    family: records[0].family || net.isIP(records[0].address),
  };
}

/**
 * Send a single HTTPS HEAD/GET request pinned to a pre-validated IP address
 * using a custom lookup callback (prevents DNS rebinding) while keeping TLS
 * SNI (`servername`) and `Host` verified against the original hostname.
 * Destroys the socket immediately after receiving response headers so no
 * video or HTML body is ever downloaded.
 */
function pinnedHttpsRequest(urlString, { method, pinnedIp, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlString);
    let settled = false;

    const req = https.request(
      {
        protocol: "https:",
        hostname: parsed.hostname,
        port: 443,
        path: `${parsed.pathname}${parsed.search}`,
        method,
        servername: parsed.hostname, // Keep TLS certificate verification & SNI intact
        headers: {
          Host: parsed.hostname,
          "User-Agent": "VMOGSU-Archive-URL-Resolver/1.1",
          Accept: "text/html,application/xhtml+xml;q=0.1",
          Connection: "close",
        },
        lookup: (_hostname, _opts, cb) => {
          cb(null, pinnedIp.address, pinnedIp.family);
        },
      },
      (res) => {
        if (settled) return;
        settled = true;
        const status = res.statusCode || 0;
        const location = typeof res.headers.location === "string" ? res.headers.location : null;
        // Immediately discard any body and release socket resources
        res.resume();
        res.destroy();
        req.destroy();
        resolve({ status, location });
      }
    );

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const err = new Error("Timed out resolving shortened TikTok URL.");
      err.name = "AbortError";
      req.destroy(err);
      reject(err);
    }, timeoutMs);

    req.on("error", (err) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(err);
    });

    req.on("close", () => {
      clearTimeout(timer);
    });

    req.end();
  });
}

async function cancelFetchBody(response) {
  try {
    if (response?.body && typeof response.body.cancel === "function") {
      await response.body.cancel();
    }
  } catch {
    // Ignore body cancellation errors on aborted/already-closed streams
  }
}

/**
 * Safely resolve a shortened TikTok share URL (vm.tiktok.com, vt.tiktok.com, or tiktok.com/t/...)
 * by manually following redirects with strict host allowlisting, DNS-rebinding-safe IP pinning,
 * response body cleanup, and an overall deadline timeout.
 *
 * Does NOT download video content or scrape HTML pages.
 *
 * @param {string} shortUrl
 * @param {{ fetchFn?: typeof fetch, lookupFn?: typeof dns.lookup, maxHops?: number, timeoutMs?: number }} [deps]
 */
export async function resolveShortTikTokUrl(shortUrl, deps = {}) {
  const fetchFn = deps.fetchFn || null;
  const lookupFn = deps.lookupFn || dns.lookup;
  const maxHops = deps.maxHops ?? MAX_REDIRECT_HOPS;
  const timeoutMs = deps.timeoutMs ?? RESOLVE_TIMEOUT_MS;
  const deadlineMs = Date.now() + timeoutMs;

  const initial = parseTikTokUrl(shortUrl);
  if (!initial.valid) {
    return { ok: false, resolvedUrl: null, parsed: null, hops: 0, error: initial.error };
  }
  if (!initial.isShortUrl) {
    return { ok: true, resolvedUrl: initial.normalizedUrl, parsed: initial, hops: 0, error: null };
  }

  let currentUrl = initial.normalizedUrl;

  for (let hop = 0; hop < maxHops; hop++) {
    const remainingMs = deadlineMs - Date.now();
    if (remainingMs <= 0) {
      return {
        ok: false,
        resolvedUrl: null,
        parsed: null,
        hops: hop,
        error: "Timed out resolving shortened TikTok URL.",
      };
    }

    const parsedCurrent = new URL(currentUrl);
    if (!ALL_ALLOWED_TIKTOK_HOSTS.has(parsedCurrent.hostname.toLowerCase())) {
      return {
        ok: false,
        resolvedUrl: null,
        parsed: null,
        hops: hop,
        error: `Redirect blocked: disallowed host "${parsedCurrent.hostname}".`,
      };
    }

    let pinnedIp;
    try {
      pinnedIp = await resolveAndAssertPublicIp(parsedCurrent.hostname, lookupFn);
    } catch (err) {
      return {
        ok: false,
        resolvedUrl: null,
        parsed: null,
        hops: hop,
        error: err instanceof Error ? err.message : "DNS security check failed.",
      };
    }

    let status = 0;
    let location = null;

    try {
      if (fetchFn) {
        // Test-injection path using fetch with strict manual redirect & body cleanup
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), remainingMs);
        try {
          let response = await fetchFn(currentUrl, {
            method: "HEAD",
            redirect: "manual",
            signal: controller.signal,
            headers: {
              "User-Agent": "VMOGSU-Archive-URL-Resolver/1.1",
              Accept: "text/html,application/xhtml+xml;q=0.1",
            },
          });
          status = response.status;
          location = response.headers.get("location");
          await cancelFetchBody(response);

          if (status === 405 || status === 403) {
            response = await fetchFn(currentUrl, {
              method: "GET",
              redirect: "manual",
              signal: controller.signal,
              headers: {
                "User-Agent": "VMOGSU-Archive-URL-Resolver/1.1",
                Accept: "text/html,application/xhtml+xml;q=0.1",
              },
            });
            status = response.status;
            location = response.headers.get("location");
            await cancelFetchBody(response);
          }
        } finally {
          clearTimeout(timer);
        }
      } else {
        // Production path: pin TCP connect to validated public IP (prevents DNS rebinding)
        let res = await pinnedHttpsRequest(currentUrl, {
          method: "HEAD",
          pinnedIp,
          timeoutMs: remainingMs,
        });
        if (res.status === 405 || res.status === 403) {
          const retryMs = deadlineMs - Date.now();
          if (retryMs <= 0) {
            return {
              ok: false,
              resolvedUrl: null,
              parsed: null,
              hops: hop,
              error: "Timed out resolving shortened TikTok URL.",
            };
          }
          res = await pinnedHttpsRequest(currentUrl, {
            method: "GET",
            pinnedIp,
            timeoutMs: retryMs,
          });
        }
        status = res.status;
        location = res.location;
      }
    } catch (err) {
      const msg =
        err && err.name === "AbortError"
          ? "Timed out resolving shortened TikTok URL."
          : "Network error resolving shortened TikTok URL.";
      return { ok: false, resolvedUrl: null, parsed: null, hops: hop, error: msg };
    }

    if (status >= 300 && status < 400) {
      if (!location) {
        return {
          ok: false,
          resolvedUrl: null,
          parsed: null,
          hops: hop + 1,
          error: "Redirect response missing Location header.",
        };
      }

      let nextUrl;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        return {
          ok: false,
          resolvedUrl: null,
          parsed: null,
          hops: hop + 1,
          error: "Redirect contained a malformed Location URL.",
        };
      }

      const checkNext = parseTikTokUrl(nextUrl);
      if (!checkNext.valid) {
        try {
          const nextHost = new URL(nextUrl).hostname.toLowerCase();
          if (!ALL_ALLOWED_TIKTOK_HOSTS.has(nextHost)) {
            return {
              ok: false,
              resolvedUrl: null,
              parsed: null,
              hops: hop + 1,
              error: `Redirect blocked: target host "${nextHost}" is not an allowed TikTok domain.`,
            };
          }
        } catch {
          // fall through
        }
        return {
          ok: false,
          resolvedUrl: null,
          parsed: null,
          hops: hop + 1,
          error: checkNext.error || "Redirect did not resolve to a valid TikTok video URL.",
        };
      }

      if (!checkNext.isShortUrl) {
        return {
          ok: true,
          resolvedUrl: checkNext.normalizedUrl,
          parsed: checkNext,
          hops: hop + 1,
          error: null,
        };
      }

      currentUrl = checkNext.normalizedUrl;
      continue;
    }

    return {
      ok: false,
      resolvedUrl: null,
      parsed: null,
      hops: hop + 1,
      error: `Shortened URL returned HTTP ${status} without redirecting to a video post.`,
    };
  }

  return {
    ok: false,
    resolvedUrl: null,
    parsed: null,
    hops: maxHops,
    error: `Exceeded maximum redirect limit (${maxHops}).`,
  };
}
