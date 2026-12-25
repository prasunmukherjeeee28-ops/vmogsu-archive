import { NextResponse } from "next/server";
import { verifyReadRequest } from "../../../lib/auth.js";
import { DEFAULT_CREATOR } from "../../../lib/constants.js";
import { isDatabaseConfigured, supabaseRepository } from "../../../lib/db.js";
import { getTodayIst } from "../../../lib/istDate.js";
import { normalizeUsername } from "../../../lib/urlValidator.js";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const auth = verifyReadRequest(request);
  if (!auth.authorized) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.configured ? 401 : 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const rawCreator = searchParams.get("creator") || DEFAULT_CREATOR.username;
  const creator =
    rawCreator === "all" ? null : normalizeUsername(rawCreator) || DEFAULT_CREATOR.username;

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error:
          "Database not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to your environment.",
        totalCollected: 0,
        collectedToday: 0,
        unverifiedCount: 0,
        todayIst: getTodayIst(),
        activeCreator: creator || "all",
        latestAdded: [],
      },
      { status: 503 }
    );
  }

  try {
    const stats = await supabaseRepository.getDashboardStats({ creator });
    return NextResponse.json({
      ok: true,
      configured: true,
      activeCreator: creator || "all",
      ...stats,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        configured: true,
        error: err instanceof Error ? err.message : "Failed to load dashboard.",
      },
      { status: 500 }
    );
  }
}
