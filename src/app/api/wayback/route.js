import { NextResponse } from "next/server";
import { verifyAdminRequest } from "../../../lib/auth.js";
import { isDatabaseConfigured } from "../../../lib/db.js";
import { createRateLimiter, checkSharedRateLimit, getClientIp } from "../../../lib/rateLimiter.js";
import { normalizeUsername } from "../../../lib/urlValidator.js";
import { scanWaybackCreator, waybackRepository } from "../../../lib/waybackRepository.js";

export const dynamic = "force-dynamic";
const localScanLimiter = createRateLimiter({ max: 1, windowMs: 60 * 60 * 1000 });

function authError(request) {
  const auth = verifyAdminRequest(request);
  if (auth.authorized) return null;
  return NextResponse.json(
    { ok: false, error: auth.error },
    { status: auth.configured ? 401 : 503 }
  );
}

export async function GET(request) {
  const denied = authError(request);
  if (denied) return denied;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Database is not configured." }, { status: 503 });
  }
  const { searchParams } = new URL(request.url);
  const rawCreator = searchParams.get("creator") || "vmogsurmom";
  const creator = normalizeUsername(rawCreator);
  const status = searchParams.get("status") || "pending";
  if (!creator || !["pending", "imported", "rejected", "already_archived", "all"].includes(status)) {
    return NextResponse.json({ ok: false, error: "Invalid creator or review status." }, { status: 400 });
  }
  try {
    const candidates = await waybackRepository.listCandidates({ creator, status });
    return NextResponse.json({ ok: true, candidates });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message || "Could not load review queue." }, { status: 500 });
  }
}

export async function POST(request) {
  const denied = authError(request);
  if (denied) return denied;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Database is not configured." }, { status: 503 });
  }

  let body;
  try { body = await request.json(); } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }
  const creator = normalizeUsername(body.creatorUsername || "vmogsurmom");
  if (!creator) return NextResponse.json({ ok: false, error: "Invalid creator username." }, { status: 400 });

  const ip = getClientIp(request);
  const rate = await checkSharedRateLimit(ip, {
    max: 1,
    windowMs: 60 * 60 * 1000,
    fallback: localScanLimiter,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: `Scan limit reached. Try again in ${rate.retryAfterSeconds}s.` },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  try {
    const result = await scanWaybackCreator(creator);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    const status = error.status || 500;
    return NextResponse.json(
      { ok: false, error: error.message || "Wayback scan failed.", retryAfter: error.retryAfter || null },
      { status, headers: error.retryAfter ? { "Retry-After": error.retryAfter } : undefined }
    );
  }
}
