import {
  MAX_FUTURE_SKEW_SECONDS,
  MIN_VALID_UNIX_SECONDS,
  VERIFICATION_STATUS,
} from "./constants.js";
import { toIstDateString } from "./istDate.js";

const VIDEO_ID_RE = /^[0-9]{10,25}$/;

/**
 * Decode an undocumented TikTok Snowflake-style video ID into a Unix timestamp.
 *
 * Known technique:
 *   const unixSeconds = Number(BigInt(videoId) >> 32n);
 *
 * IMPORTANT: This is an undocumented heuristic, NOT an official TikTok API guarantee.
 * Every decoded timestamp is validated against plausible platform launch/current bounds.
 * If validation fails, no date is invented; the record is marked "unverified".
 *
 * @param {string|null|undefined} videoId
 * @param {{ nowMs?: number }} [options]
 * @returns {{
 *   ok: boolean,
 *   videoId: string|null,
 *   unixSeconds: number|null,
 *   uploadTimestamp: string|null,
 *   uploadDateIst: string|null,
 *   verificationStatus: string,
 *   reason: string|null
 * }}
 */
export function decodeTikTokVideoIdTimestamp(videoId, options = {}) {
  const nowMs = typeof options.nowMs === "number" ? options.nowMs : Date.now();
  const maxValidUnixSeconds = Math.floor(nowMs / 1000) + MAX_FUTURE_SKEW_SECONDS;

  if (typeof videoId !== "string" || !VIDEO_ID_RE.test(videoId.trim())) {
    return {
      ok: false,
      videoId: null,
      unixSeconds: null,
      uploadTimestamp: null,
      uploadDateIst: null,
      verificationStatus: VERIFICATION_STATUS.UNVERIFIED,
      reason: "Missing or invalid numeric video ID (expected 10-25 digits).",
    };
  }

  const cleanId = videoId.trim();
  let unixSecondsBig;
  try {
    unixSecondsBig = BigInt(cleanId) >> 32n;
  } catch {
    return {
      ok: false,
      videoId: cleanId,
      unixSeconds: null,
      uploadTimestamp: null,
      uploadDateIst: null,
      verificationStatus: VERIFICATION_STATUS.UNVERIFIED,
      reason: "Failed to decode video ID with BigInt bit-shift.",
    };
  }

  // Ensure it fits safely into a standard integer number before conversion
  if (unixSecondsBig <= 0n || unixSecondsBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    return {
      ok: false,
      videoId: cleanId,
      unixSeconds: null,
      uploadTimestamp: null,
      uploadDateIst: null,
      verificationStatus: VERIFICATION_STATUS.UNVERIFIED,
      reason: "Decoded timestamp value is outside safe integer range.",
    };
  }

  const unixSeconds = Number(unixSecondsBig);

  if (
    !Number.isFinite(unixSeconds) ||
    unixSeconds < MIN_VALID_UNIX_SECONDS ||
    unixSeconds > maxValidUnixSeconds
  ) {
    return {
      ok: false,
      videoId: cleanId,
      unixSeconds: null,
      uploadTimestamp: null,
      uploadDateIst: null,
      verificationStatus: VERIFICATION_STATUS.UNVERIFIED,
      reason: `Decoded Unix timestamp (${unixSeconds}) falls outside valid range [${MIN_VALID_UNIX_SECONDS}, ${maxValidUnixSeconds}].`,
    };
  }

  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) {
    return {
      ok: false,
      videoId: cleanId,
      unixSeconds: null,
      uploadTimestamp: null,
      uploadDateIst: null,
      verificationStatus: VERIFICATION_STATUS.UNVERIFIED,
      reason: "Decoded date is invalid.",
    };
  }

  return {
    ok: true,
    videoId: cleanId,
    unixSeconds,
    uploadTimestamp: date.toISOString(),
    uploadDateIst: toIstDateString(date),
    verificationStatus: VERIFICATION_STATUS.DECODED_SNOWFLAKE,
    reason: null,
  };
}
