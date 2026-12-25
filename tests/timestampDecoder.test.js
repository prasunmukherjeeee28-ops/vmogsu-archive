import test from "node:test";
import assert from "node:assert/strict";
import { decodeTikTokVideoIdTimestamp } from "../src/lib/timestampDecoder.js";
import { parseTikTokUrl } from "../src/lib/urlValidator.js";

function makeSnowflakeId(unixSeconds, lowBits = 123456n) {
  return ((BigInt(unixSeconds) << 32n) | lowBits).toString();
}

test("5. Synthetic timestamp decoding extracts exact UTC and IST date via BigInt >> 32n", () => {
  // 2026-12-25T14:09:52Z == 2026-12-25 19:39:52 IST
  const targetUnix = Math.floor(Date.parse("2026-12-25T14:09:52Z") / 1000);
  const videoId = makeSnowflakeId(targetUnix);

  const decoded = decodeTikTokVideoIdTimestamp(videoId, {
    nowMs: Date.parse("2026-12-25T15:00:00Z"),
  });

  assert.equal(decoded.ok, true);
  assert.equal(decoded.unixSeconds, targetUnix);
  assert.equal(decoded.uploadTimestamp, "2026-12-25T14:09:52.000Z");
  assert.equal(decoded.uploadDateIst, "2026-12-25");
  assert.equal(decoded.verificationStatus, "decoded_snowflake");
});

test("6b. Real publicly cited TikTok video URLs match independently documented upload dates/bounds", () => {
  // IMPORTANT: Snowflake decoding (`BigInt(videoId) >> 32n`) is an undocumented
  // heuristic, NOT an official TikTok API guarantee. Live verification against
  // TikTok's web pages requires network access.
  const nowMs = Date.parse("2026-12-25T15:00:00Z");
  const knownPublicVideos = [
    {
      label: "Bella Poarch - M to the B",
      source:
        "Wikipedia ('Bella Poarch'), HighSocial ('Most Liked Video on TikTok', Apr 17 2025), and CringeMDb cite Aug 17, 2020 (US) / Aug 18, 2020 (UTC/IST).",
      url: "https://www.tiktok.com/@bellapoarch/video/6862153058223197445",
      expectedUtcPrefix: "2020-08-18T02:58:33",
      expectedIstDate: "2020-08-18",
      publishedBeforeIso: "2020-08-19T00:00:00Z",
    },
    {
      label: "Charli D'Amelio (cited in June 30, 2022 article)",
      source:
        "The Influence Agency ('Top American TikTokers to Follow', published June 30, 2022) embeds this URL, corroborating pre-June 30, 2022 upload (not exact second).",
      url: "https://www.tiktok.com/@charlidamelio/video/7109611188123651370",
      expectedUtcPrefix: "2022-06-15T23:22:29",
      expectedIstDate: "2022-06-16",
      publishedBeforeIso: "2022-06-30T23:59:59Z",
    },
    {
      label: "Zach King (cited in June 30, 2022 article)",
      source:
        "The Influence Agency ('Top American TikTokers to Follow', published June 30, 2022) embeds this URL, corroborating pre-June 30, 2022 upload (not exact second).",
      url: "https://www.tiktok.com/@zachking/video/7097227198926703918",
      expectedUtcPrefix: "2022-05-13T14:26:16",
      expectedIstDate: "2022-05-13",
      publishedBeforeIso: "2022-06-30T23:59:59Z",
    },
  ];

  for (const sample of knownPublicVideos) {
    const parsed = parseTikTokUrl(sample.url);
    assert.equal(parsed.valid, true, `Failed to parse ${sample.label}`);
    const decoded = decodeTikTokVideoIdTimestamp(parsed.videoId, { nowMs });
    assert.equal(decoded.ok, true, `Failed to decode ${sample.label}`);
    assert.ok(
      decoded.uploadTimestamp.startsWith(sample.expectedUtcPrefix),
      `Expected ${sample.label} to start with ${sample.expectedUtcPrefix}, got ${decoded.uploadTimestamp}`
    );
    assert.ok(
      Date.parse(decoded.uploadTimestamp) <= Date.parse(sample.publishedBeforeIso),
      `Decoded date for ${sample.label} must precede source date ${sample.publishedBeforeIso}`
    );
    assert.equal(decoded.uploadDateIst, sample.expectedIstDate);
    assert.equal(decoded.verificationStatus, "decoded_snowflake");
    assert.ok(sample.source.length > 0);
  }
});

test("8. Invalid, out-of-range, and malformed video IDs return unverified without inventing dates", () => {
  const nowMs = Date.parse("2026-12-25T15:00:00Z");
  const cases = [
    null,
    "",
    "abc123",
    "12345", // too short
    makeSnowflakeId(1000000000), // year 2001 (before TikTok existed)
    makeSnowflakeId(Math.floor(nowMs / 1000) + 10 * 24 * 3600), // 10 days in the future
  ];

  for (const id of cases) {
    const res = decodeTikTokVideoIdTimestamp(id, { nowMs });
    assert.equal(res.ok, false, `Expected failure for ${id}`);
    assert.equal(res.uploadTimestamp, null);
    assert.equal(res.uploadDateIst, null);
    assert.equal(res.verificationStatus, "unverified");
  }
});
