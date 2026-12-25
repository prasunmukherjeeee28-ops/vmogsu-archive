import { DEFAULT_CREATOR, MAX_LINKS_PER_SUBMISSION, VERIFICATION_STATUS } from "./constants.js";
import { decodeTikTokVideoIdTimestamp } from "./timestampDecoder.js";
import { resolveShortTikTokUrl } from "./tiktokResolver.js";
import { extractUrlsFromText, normalizeUsername, parseTikTokUrl } from "./urlValidator.js";

/**
 * Process a single raw TikTok URL into a validated database record without writing to the DB.
 * Handles shortened URL resolution, Snowflake timestamp decoding, and unverified fallback.
 */
export async function processSingleUrl(rawUrl, options = {}) {
  const defaultCreator =
    normalizeUsername(options.creatorUsername) || DEFAULT_CREATOR.username;
  const resolver = options.resolver || resolveShortTikTokUrl;
  const nowMs = typeof options.nowMs === "number" ? options.nowMs : Date.now();

  const parsed = parseTikTokUrl(rawUrl);
  if (!parsed.valid) {
    return { ok: false, status: "invalid", input: rawUrl, error: parsed.error };
  }

  let resolvedUrl = parsed.normalizedUrl;
  let effectiveParsed = parsed;
  let notes = null;

  if (parsed.isShortUrl) {
    const resolved = await resolver(parsed.normalizedUrl);
    if (resolved.ok && resolved.parsed) {
      resolvedUrl = resolved.resolvedUrl;
      effectiveParsed = resolved.parsed;
    } else {
      // Save shortened share link as unverified rather than inventing a video ID or date.
      notes = resolved.error || "Shortened URL could not be resolved; saved as unverified.";
      return {
        ok: true,
        status: "ready",
        record: {
          video_id: null,
          canonical_url: parsed.canonicalUrl,
          original_url: parsed.normalizedUrl,
          resolved_url: null,
          creator_username: defaultCreator,
          content_type: "unknown",
          upload_timestamp: null,
          upload_date_ist: null,
          verification_status: VERIFICATION_STATUS.UNVERIFIED,
          notes,
          date_added: new Date(nowMs).toISOString(),
        },
      };
    }
  }

  const creatorUsername = effectiveParsed.username || defaultCreator;
  const decoded = decodeTikTokVideoIdTimestamp(effectiveParsed.videoId, { nowMs });

  if (!decoded.ok) {
    notes = decoded.reason || "Upload timestamp could not be decoded; saved as unverified.";
  }

  return {
    ok: true,
    status: "ready",
    record: {
      video_id: effectiveParsed.videoId || null,
      canonical_url: effectiveParsed.canonicalUrl,
      original_url: parsed.normalizedUrl,
      resolved_url: resolvedUrl,
      creator_username: creatorUsername,
      content_type: effectiveParsed.contentType || "video",
      upload_timestamp: decoded.uploadTimestamp,
      upload_date_ist: decoded.uploadDateIst,
      verification_status: decoded.verificationStatus,
      notes,
      date_added: new Date(nowMs).toISOString(),
    },
  };
}

/**
 * Submit one or more URLs (or pasted text containing URLs) into the repository.
 * Performs duplicate detection both within the submitted batch and against the database.
 */
export async function submitLinksBatch({ text, urls, creatorUsername, repo, resolver, nowMs }) {
  const candidates = [];
  if (Array.isArray(urls)) {
    for (const u of urls) {
      if (typeof u === "string" && u.trim()) candidates.push(u.trim());
    }
  }
  if (typeof text === "string" && text.trim()) {
    candidates.push(...extractUrlsFromText(text));
  }

  const uniqueInputs = [...new Set(candidates)];
  if (uniqueInputs.length === 0) {
    return {
      ok: false,
      error: "No URLs found. Paste one or more TikTok links.",
      summary: { total: 0, added: 0, duplicates: 0, unverified: 0, invalid: 0 },
      results: [],
    };
  }

  if (uniqueInputs.length > MAX_LINKS_PER_SUBMISSION) {
    return {
      ok: false,
      error: `Too many links at once. Maximum ${MAX_LINKS_PER_SUBMISSION} URLs per submission.`,
      summary: {
        total: uniqueInputs.length,
        added: 0,
        duplicates: 0,
        unverified: 0,
        invalid: 0,
      },
      results: [],
    };
  }

  const summary = {
    total: uniqueInputs.length,
    added: 0,
    duplicates: 0,
    unverified: 0,
    invalid: 0,
  };
  const results = [];
  const seenVideoIds = new Set();
  const seenCanonicalUrls = new Set();

  for (const input of uniqueInputs) {
    const processed = await processSingleUrl(input, { creatorUsername, resolver, nowMs });
    if (!processed.ok) {
      summary.invalid += 1;
      results.push({
        input,
        status: "invalid",
        error: processed.error,
      });
      continue;
    }

    const { record } = processed;
    if (
      (record.video_id && seenVideoIds.has(record.video_id)) ||
      seenCanonicalUrls.has(record.canonical_url)
    ) {
      summary.duplicates += 1;
      results.push({
        input,
        status: "duplicate",
        video_id: record.video_id,
        canonical_url: record.canonical_url,
        message: "Duplicate within this submission batch.",
      });
      continue;
    }

    const existing = await repo.findDuplicate({
      videoId: record.video_id,
      canonicalUrl: record.canonical_url,
    });
    if (existing) {
      summary.duplicates += 1;
      results.push({
        input,
        status: "duplicate",
        video_id: existing.video_id,
        canonical_url: existing.canonical_url,
        existing_id: existing.id,
        message: "Already exists in archive.",
      });
      continue;
    }

    try {
      const saved = await repo.insertLink(record);
      if (saved.video_id) seenVideoIds.add(saved.video_id);
      seenCanonicalUrls.add(saved.canonical_url);
      summary.added += 1;
      if (saved.verification_status === VERIFICATION_STATUS.UNVERIFIED) {
        summary.unverified += 1;
      }
      results.push({
        input,
        status: saved.verification_status === VERIFICATION_STATUS.UNVERIFIED ? "added_unverified" : "added",
        record: saved,
      });
    } catch (err) {
      if (err && err.code === "DUPLICATE") {
        summary.duplicates += 1;
        results.push({
          input,
          status: "duplicate",
          video_id: record.video_id,
          canonical_url: record.canonical_url,
          message: "Already exists in archive.",
        });
      } else {
        throw err;
      }
    }
  }

  return { ok: true, summary, results };
}

/**
 * In-memory filtering helper (mirrors exact SQL UTC half-open interval semantics):
 *   upload_timestamp >= startUtc AND upload_timestamp < endUtc
 */
export function filterRecordsByUtcBounds(records, startUtc, endUtc) {
  const startMs = startUtc ? Date.parse(startUtc) : null;
  const endMs = endUtc ? Date.parse(endUtc) : null;
  return records.filter((rec) => {
    if (!rec.upload_timestamp) return false;
    const tsMs = Date.parse(rec.upload_timestamp);
    if (Number.isNaN(tsMs)) return false;
    if (startMs !== null && tsMs < startMs) return false;
    if (endMs !== null && tsMs >= endMs) return false;
    return true;
  });
}
