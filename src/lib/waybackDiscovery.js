import { normalizeUsername, parseTikTokUrl } from "./urlValidator.js";

export const WAYBACK_CDX_ENDPOINT = "https://web.archive.org/cdx/search/cdx";
export const WAYBACK_MAX_RESULTS = 100;

/**
 * Build one bounded CDX lookup for a single creator's public video URL pattern.
 * This never requests archived replay pages or media files.
 */
export function buildWaybackCdxUrl(rawUsername, limit = WAYBACK_MAX_RESULTS) {
  const username = normalizeUsername(rawUsername);
  if (!username) throw new Error("Invalid creator username.");

  const url = new URL(WAYBACK_CDX_ENDPOINT);
  url.searchParams.set("url", `https://www.tiktok.com/@${username}/video/*`);
  url.searchParams.set("output", "json");
  url.searchParams.set("fl", "timestamp,original,statuscode,mimetype");
  url.searchParams.append("filter", "statuscode:200");
  url.searchParams.append("filter", "mimetype:text/html");
  url.searchParams.set("collapse", "urlkey");
  url.searchParams.set(
    "limit",
    String(Math.min(Math.max(1, Number(limit) || WAYBACK_MAX_RESULTS), WAYBACK_MAX_RESULTS))
  );
  return url.toString();
}

/**
 * Convert CDX JSON rows into review candidates. CDX timestamps describe when
 * the Internet Archive captured a page, not when TikTok published the video.
 */
export function parseWaybackCdxRows(payload, rawUsername) {
  const username = normalizeUsername(rawUsername);
  if (!username || !Array.isArray(payload)) return [];

  const candidates = new Map();
  for (const row of payload) {
    if (!Array.isArray(row) || row.length < 4) continue;
    const [captureTimestamp, originalUrl, statusCode, mimeType] = row;

    if (
      captureTimestamp === "timestamp" ||
      typeof captureTimestamp !== "string" ||
      !/^\d{14}$/.test(captureTimestamp) ||
      String(statusCode) !== "200" ||
      String(mimeType).toLowerCase() !== "text/html" ||
      typeof originalUrl !== "string"
    ) {
      continue;
    }

    const parsed = parseTikTokUrl(originalUrl);
    if (
      !parsed.valid ||
      parsed.isShortUrl ||
      parsed.username !== username ||
      parsed.contentType !== "video" ||
      !parsed.videoId
    ) {
      continue;
    }

    if (!candidates.has(parsed.canonicalUrl)) {
      candidates.set(parsed.canonicalUrl, {
        creator_username: username,
        video_id: parsed.videoId,
        canonical_url: parsed.canonicalUrl,
        original_url: parsed.canonicalUrl,
        source: "wayback_cdx",
        capture_timestamp: captureTimestamp,
        capture_status_code: 200,
        capture_mimetype: "text/html",
        review_status: "pending",
      });
    }
  }

  return [...candidates.values()];
}
