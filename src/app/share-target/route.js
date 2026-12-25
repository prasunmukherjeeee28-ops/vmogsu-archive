import { NextResponse } from "next/server";
import { extractUrlsFromText } from "../../lib/urlValidator.js";

/**
 * Android PWA Web Share Target handler.
 * Receives shared title/text/url from Android's share sheet, extracts any URLs,
 * and redirects cleanly to /?shared=<encoded-urls> so the user can review and save.
 */
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const combined = [
    searchParams.get("url") || "",
    searchParams.get("text") || "",
    searchParams.get("title") || "",
  ]
    .filter(Boolean)
    .join(" ");

  const urls = extractUrlsFromText(combined);
  const redirectUrl = new URL("/", request.url);
  if (urls.length > 0) {
    redirectUrl.searchParams.set("shared", urls.join("\n"));
  } else if (combined.trim()) {
    redirectUrl.searchParams.set("shared", combined.trim().slice(0, 1000));
  }

  return NextResponse.redirect(redirectUrl, 303);
}
