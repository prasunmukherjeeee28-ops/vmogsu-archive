import { NextResponse } from "next/server.js";
import { submitLinksBatch } from "../../../lib/archiveService.js";
import { verifyAdminRequest, verifyReadRequest } from "../../../lib/auth.js";
import { DEFAULT_CREATOR } from "../../../lib/constants.js";
import { isDatabaseConfigured, supabaseRepository } from "../../../lib/db.js";
import {
  getIstDayBoundsUtc,
  getIstMonthBoundsUtc,
  getIstRangeBoundsUtc,
} from "../../../lib/istDate.js";
import { checkSharedRateLimit, getClientIp } from "../../../lib/rateLimiter.js";
import { normalizeUsername } from "../../../lib/urlValidator.js";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveDateFilterParams(searchParams) {
  const mode = searchParams.get("mode") || "date";
  const date = searchParams.get("date");
  const month = searchParams.get("month");
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  if (mode === "all") {
    return { ok: true, bounds: null, label: "All collected dates" };
  }

  if (mode === "month" && month) {
    const bounds = getIstMonthBoundsUtc(month);
    if (!bounds) return { ok: false, error: "Invalid month format. Use YYYY-MM." };
    return { ok: true, bounds, label: `Month ${month} (IST)` };
  }

  if (mode === "range" && from && to) {
    const bounds = getIstRangeBoundsUtc(from, to);
    if (!bounds) {
      return { ok: false, error: "Invalid date range. Ensure YYYY-MM-DD and start <= end." };
    }
    return { ok: true, bounds, label: `${from} to ${to} (IST)` };
  }

  if (mode === "date" && date) {
    const bounds = getIstDayBoundsUtc(date);
    if (!bounds) return { ok: false, error: "Invalid date format. Use YYYY-MM-DD." };
    return { ok: true, bounds, label: `${date} (IST)` };
  }

  return { ok: true, bounds: null, label: "All collected dates" };
}

export async function GET(request) {
  const auth = verifyReadRequest(request);
  if (!auth.authorized) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.configured ? 401 : 503 }
    );
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error: "Database not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
        items: [],
        total: 0,
      },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const rawCreator = searchParams.get("creator") || DEFAULT_CREATOR.username;
  const creator =
    rawCreator === "all" ? null : normalizeUsername(rawCreator) || DEFAULT_CREATOR.username;
  const status = searchParams.get("status") || "";

  const dateFilter = resolveDateFilterParams(searchParams);
  if (!dateFilter.ok) {
    return NextResponse.json({ ok: false, error: dateFilter.error }, { status: 400 });
  }

  try {
    const limitParam = Math.min(Math.max(1, Number(searchParams.get("limit")) || 100), 500);
    const offsetParam = Math.max(0, Number(searchParams.get("offset")) || 0);
    const { items, total, limit, offset, hasMore } = await supabaseRepository.queryLinks({
      creator,
      startUtc: dateFilter.bounds?.startUtc || null,
      endUtc: dateFilter.bounds?.endUtc || null,
      status: status || null,
      limit: limitParam,
      offset: offsetParam,
    });
    return NextResponse.json({
      ok: true,
      items,
      total,
      limit,
      offset,
      hasMore,
      filterLabel: dateFilter.label,
      utcBounds: dateFilter.bounds
        ? { startUtc: dateFilter.bounds.startUtc, endUtc: dateFilter.bounds.endUtc }
        : null,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Query failed." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  // Require ADMIN_API_KEY for link submissions to prevent unauthorized archive pollution
  // and SSRF resolver abuse.
  const auth = verifyAdminRequest(request);
  if (!auth.authorized) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.configured ? 401 : 503 }
    );
  }

  const clientIp = getClientIp(request);
  const rate = await checkSharedRateLimit(clientIp);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Rate limit exceeded. Try again in ${rate.retryAfterSeconds}s.`,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(rate.retryAfterSeconds),
          "X-RateLimit-Limit": String(rate.limit),
          "X-RateLimit-Remaining": "0",
          "X-RateLimit-Backend": rate.backend,
        },
      }
    );
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        error: "Database not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
      },
      { status: 503 }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const outcome = await submitLinksBatch({
      text: body.text,
      urls: body.urls,
      creatorUsername: body.creatorUsername || DEFAULT_CREATOR.username,
      repo: supabaseRepository,
    });
    return NextResponse.json(outcome, {
      status: outcome.ok ? 200 : 400,
      headers: {
        "X-RateLimit-Limit": String(rate.limit),
        "X-RateLimit-Remaining": String(rate.remaining),
        "X-RateLimit-Backend": rate.backend,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to save links." },
      { status: 500 }
    );
  }
}

export async function DELETE(request) {
  const auth = verifyAdminRequest(request);
  if (!auth.authorized) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.configured ? 401 : 503 }
    );
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database is not configured." },
      { status: 503 }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  const ids = Array.isArray(body.ids)
    ? body.ids.filter((id) => typeof id === "string" && UUID_RE.test(id))
    : [];

  if (ids.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Provide at least one valid record UUID to delete." },
      { status: 400 }
    );
  }

  if (ids.length > 200) {
    return NextResponse.json(
      { ok: false, error: "Maximum 200 records can be deleted in a single request." },
      { status: 400 }
    );
  }

  try {
    const deletedCount = await supabaseRepository.deleteLinksByIds(ids);
    return NextResponse.json({ ok: true, deletedCount });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Bulk delete failed." },
      { status: 500 }
    );
  }
}
