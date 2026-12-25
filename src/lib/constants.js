export const DEFAULT_CREATOR = {
  username: "vmogsurmom",
  display_name: "Humble mogger",
  is_default: true,
};

export const TIMEZONE_IST = "Asia/Kolkata";
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // +05:30 = 19,800,000 ms

// TikTok launched globally around September 2016 (Musical.ly earlier ~2014).
// Any decoded Unix timestamp outside this window is treated as invalid/unverified.
export const MIN_VALID_UNIX_SECONDS = 1400000000; // 2014-05-13T16:53:20Z
export const MAX_FUTURE_SKEW_SECONDS = 24 * 60 * 60; // allow +24h clock skew

export const MAX_LINKS_PER_SUBMISSION = 50;
export const MAX_URL_LENGTH = 1024;
export const MAX_REDIRECT_HOPS = 5;
export const RESOLVE_TIMEOUT_MS = 6000;

export const VERIFICATION_STATUS = {
  DECODED_SNOWFLAKE: "decoded_snowflake",
  VERIFIED: "verified",
  UNVERIFIED: "unverified",
};
