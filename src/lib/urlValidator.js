import { MAX_URL_LENGTH } from "./constants.js";

// Allowed standard TikTok hostnames
export const STANDARD_TIKTOK_HOSTS = new Set([
  "tiktok.com",
  "www.tiktok.com",
  "m.tiktok.com",
]);

// Allowed shortened TikTok share hostnames (server-side redirect resolution only)
export const SHORT_TIKTOK_HOSTS = new Set([
  "vm.tiktok.com",
  "vt.tiktok.com",
]);

export const ALL_ALLOWED_TIKTOK_HOSTS = new Set([
  ...STANDARD_TIKTOK_HOSTS,
  ...SHORT_TIKTOK_HOSTS,
]);

// Matches /@username/video/7452345678901234567 or /@username/photo/7452345678901234567
const USER_POST_RE = /^\/@([a-zA-Z0-9._]{2,24})\/(video|photo)\/([0-9]{10,25})(?:\/|$)/;
// Matches /t/ZT8xxxxxx/ (TikTok share redirect on www.tiktok.com)
const SHORT_PATH_RE = /^\/t\/[a-zA-Z0-9_-]{4,32}(?:\/|$)/;
// Matches /v/7452345678901234567.html or /embed/v2/7452345678901234567
const DIRECT_VIDEO_ID_RE = /^\/(?:v|embed\/v2)\/([0-9]{10,25})(?:\.html|\/|$)/;
// Matches /ZT8xxxxxx/ on vm.tiktok.com or vt.tiktok.com
const SUBDOMAIN_SHORT_CODE_RE = /^\/[a-zA-Z0-9_-]{4,32}(?:\/|$)/;

/**
 * Normalize a creator username: trim, strip leading @, lowercase.
 * @param {string} raw
 * @returns {string|null}
 */
export function normalizeUsername(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^@+/, "").toLowerCase();
  if (!/^[a-z0-9._]{2,24}$/.test(cleaned)) return null;
  return cleaned;
}

/**
 * Extract candidate URLs from arbitrary pasted text (supports newlines, spaces, commas,
 * and TikTok share captions like "Check out this video! https://vm.tiktok.com/ZM.../").
 * @param {string} text
 * @returns {string[]}
 */
export function extractUrlsFromText(text) {
  if (typeof text !== "string") return [];
  const matches = text.match(/https?:\/\/[^\s<>"'`]+/gi) || [];
  const cleaned = [];
  const seen = new Set();
  for (const raw of matches) {
    // Strip trailing punctuation often included when copying share text
    const trimmed = raw.replace(/[),.;!?]+$/, "");
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      cleaned.push(trimmed);
    }
  }
  return cleaned;
}

/**
 * Strictly validate and classify a submitted TikTok URL.
 * Rejects non-https/http schemes, credentials in URL, private/non-TikTok hosts, and malformed paths.
 *
 * @param {string} rawInput
 * @returns {{
 *   valid: boolean,
 *   isShortUrl: boolean,
 *   normalizedUrl: string|null,
 *   canonicalUrl: string|null,
 *   hostname: string|null,
 *   username: string|null,
 *   contentType: 'video'|'photo'|'unknown',
 *   videoId: string|null,
 *   error: string|null
 * }}
 */
export function parseTikTokUrl(rawInput) {
  if (typeof rawInput !== "string") {
    return invalidResult("URL must be a string.");
  }

  const trimmed = rawInput.trim();
  if (!trimmed) {
    return invalidResult("URL cannot be empty.");
  }
  if (trimmed.length > MAX_URL_LENGTH) {
    return invalidResult(`URL exceeds maximum allowed length (${MAX_URL_LENGTH}).`);
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return invalidResult("Malformed URL.");
  }

  // Only permit https (and upgrade plain http strictly for TikTok hosts)
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return invalidResult("Only HTTPS/HTTP URLs are allowed.");
  }

  // Block embedded credentials (e.g. https://tiktok.com@evil.com)
  if (parsed.username || parsed.password) {
    return invalidResult("URLs containing credentials are not permitted.");
  }

  // Block explicit non-standard ports
  if (parsed.port && parsed.port !== "443" && parsed.port !== "80") {
    return invalidResult("Custom ports are not permitted.");
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALL_ALLOWED_TIKTOK_HOSTS.has(hostname)) {
    return invalidResult(
      `Unsupported domain "${hostname}". Only TikTok domains are allowed.`
    );
  }

  // Always normalize to HTTPS without fragments
  parsed.protocol = "https:";
  parsed.port = "";
  parsed.hash = "";

  const isShortHost = SHORT_TIKTOK_HOSTS.has(hostname);
  const isShortPath = STANDARD_TIKTOK_HOSTS.has(hostname) && SHORT_PATH_RE.test(parsed.pathname);

  if (isShortHost) {
    if (!SUBDOMAIN_SHORT_CODE_RE.test(parsed.pathname)) {
      return invalidResult("Invalid shortened TikTok share URL path.");
    }
    const cleanShort = `https://${hostname}${parsed.pathname.replace(/\/+$/, "/")}`;
    return {
      valid: true,
      isShortUrl: true,
      normalizedUrl: cleanShort,
      canonicalUrl: cleanShort.toLowerCase(),
      hostname,
      username: null,
      contentType: "unknown",
      videoId: null,
      error: null,
    };
  }

  if (isShortPath) {
    const cleanShort = `https://www.tiktok.com${parsed.pathname.replace(/\/+$/, "/")}`;
    return {
      valid: true,
      isShortUrl: true,
      normalizedUrl: cleanShort,
      canonicalUrl: cleanShort.toLowerCase(),
      hostname: "www.tiktok.com",
      username: null,
      contentType: "unknown",
      videoId: null,
      error: null,
    };
  }

  // Standard /@username/video/<id> or /@username/photo/<id>
  const userPostMatch = parsed.pathname.match(USER_POST_RE);
  if (userPostMatch) {
    const username = userPostMatch[1].toLowerCase();
    const contentType = userPostMatch[2].toLowerCase();
    const videoId = userPostMatch[3];
    const canonicalUrl = `https://www.tiktok.com/@${username}/${contentType}/${videoId}`;
    return {
      valid: true,
      isShortUrl: false,
      normalizedUrl: canonicalUrl,
      canonicalUrl,
      hostname: "www.tiktok.com",
      username,
      contentType,
      videoId,
      error: null,
    };
  }

  // Direct /v/<id>.html or /embed/v2/<id>
  const directMatch = parsed.pathname.match(DIRECT_VIDEO_ID_RE);
  if (directMatch) {
    const videoId = directMatch[1];
    const canonicalUrl = `https://www.tiktok.com/video/${videoId}`;
    return {
      valid: true,
      isShortUrl: false,
      normalizedUrl: `https://${hostname}${parsed.pathname}`,
      canonicalUrl,
      hostname,
      username: null,
      contentType: "video",
      videoId,
      error: null,
    };
  }

  // Allow query-param item_id on mobile share links if present
  const itemId = parsed.searchParams.get("item_id");
  if (itemId && /^[0-9]{10,25}$/.test(itemId)) {
    const canonicalUrl = `https://www.tiktok.com/video/${itemId}`;
    return {
      valid: true,
      isShortUrl: false,
      normalizedUrl: canonicalUrl,
      canonicalUrl,
      hostname: "www.tiktok.com",
      username: null,
      contentType: "video",
      videoId: itemId,
      error: null,
    };
  }

  return invalidResult(
    "URL is a TikTok domain but not a recognized video, photo, or share URL."
  );
}

function invalidResult(error) {
  return {
    valid: false,
    isShortUrl: false,
    normalizedUrl: null,
    canonicalUrl: null,
    hostname: null,
    username: null,
    contentType: "unknown",
    videoId: null,
    error,
  };
}
