import test from "node:test";
import assert from "node:assert/strict";
import {
  extractUrlsFromText,
  normalizeUsername,
  parseTikTokUrl,
} from "../src/lib/urlValidator.js";

test("1. Valid TikTok video URLs parse accurately", () => {
  const res = parseTikTokUrl(
    "https://www.tiktok.com/@vmogsurmom/video/7452345678901234567?is_from_webapp=1&sender_device=pc"
  );
  assert.equal(res.valid, true);
  assert.equal(res.isShortUrl, false);
  assert.equal(res.username, "vmogsurmom");
  assert.equal(res.contentType, "video");
  assert.equal(res.videoId, "7452345678901234567");
  assert.equal(
    res.canonicalUrl,
    "https://www.tiktok.com/@vmogsurmom/video/7452345678901234567"
  );
});

test("2. Shortened TikTok share URLs are recognized as short URLs", () => {
  for (const url of [
    "https://vm.tiktok.com/ZM8abc123/",
    "https://vt.tiktok.com/ZS9xyz789/",
    "https://www.tiktok.com/t/ZT8abcdef/",
  ]) {
    const res = parseTikTokUrl(url);
    assert.equal(res.valid, true, `Expected valid for ${url}`);
    assert.equal(res.isShortUrl, true, `Expected isShortUrl=true for ${url}`);
    assert.equal(res.videoId, null);
  }
});

test("3. Invalid and unsafe URLs are rejected", () => {
  const badUrls = [
    "",
    "not-a-url",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "ftp://tiktok.com/@vmogsurmom/video/7452345678901234567",
    "https://evil.com/@vmogsurmom/video/7452345678901234567",
    "https://www.tiktok.com.evil.com/@vmogsurmom/video/7452345678901234567",
    "https://tiktok.com@evil.com/@vmogsurmom/video/7452345678901234567",
    "https://www.tiktok.com:8443/@vmogsurmom/video/7452345678901234567",
    "https://127.0.0.1/@vmogsurmom/video/7452345678901234567",
    "https://www.tiktok.com/@vmogsurmom",
  ];
  for (const bad of badUrls) {
    const res = parseTikTokUrl(bad);
    assert.equal(res.valid, false, `Expected invalid for ${bad}`);
  }
});

test("9. Photo-post URLs are parsed with contentType='photo'", () => {
  const res = parseTikTokUrl(
    "https://www.tiktok.com/@vmogsurmom/photo/7452345678901234567"
  );
  assert.equal(res.valid, true);
  assert.equal(res.contentType, "photo");
  assert.equal(res.videoId, "7452345678901234567");
  assert.equal(res.username, "vmogsurmom");
});

test("extractUrlsFromText extracts multiple URLs from pasted share text", () => {
  const text = `Check this https://vm.tiktok.com/ZM8abc123/ and also https://www.tiktok.com/@vmogsurmom/video/7452345678901234567, plus duplicate https://vm.tiktok.com/ZM8abc123/.`;
  const urls = extractUrlsFromText(text);
  assert.deepEqual(urls, [
    "https://vm.tiktok.com/ZM8abc123/",
    "https://www.tiktok.com/@vmogsurmom/video/7452345678901234567",
  ]);
});

test("normalizeUsername cleans leading @ and lowercases", () => {
  assert.equal(normalizeUsername("@VmogSurMom"), "vmogsurmom");
  assert.equal(normalizeUsername("bad user!"), null);
});
