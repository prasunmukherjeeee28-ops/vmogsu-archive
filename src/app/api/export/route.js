import { NextResponse } from "next/server";
import { verifyReadRequest } from "../../../lib/auth.js";
import { DEFAULT_CREATOR } from "../../../lib/constants.js";
import { isDatabaseConfigured, supabaseRepository } from "../../../lib/db.js";
import {
  getIstDayBoundsUtc,
  getIstMonthBoundsUtc,
  getIstRangeBoundsUtc,
} from "../../../lib/istDate.js";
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

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database not configured." },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const rawCreator = searchParams.get("creator") || DEFAULT_CREATOR.username;
  const creator =
    rawCreator === "all" ? null : normalizeUsername(rawCreator) || DEFAULT_CREATOR.username;
  const mode = searchParams.get("mode") || "all";
  const status = searchParams.get("status") || null;

  let bounds = null;
  let filenameSuffix = "all";

  if (mode === "date" && searchParams.get("date")) {
    const date = searchParams.get("date");
    bounds = getIstDayBoundsUtc(date);
    if (!bounds) {
      return NextResponse.json({ ok: false, error: "Invalid date format." }, { status: 400 });
    }
    filenameSuffix = date;
  } else if (mode === "month" && searchParams.get("month")) {
    const month = searchParams.get("month");
    bounds = getIstMonthBoundsUtc(month);
    if (!bounds) {
      return NextResponse.json({ ok: false, error: "Invalid month format." }, { status: 400 });
    }
    filenameSuffix = month;
  } else if (mode === "range" && searchParams.get("from") && searchParams.get("to")) {
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    bounds = getIstRangeBoundsUtc(from, to);
    if (!bounds) {
      return NextResponse.json({ ok: false, error: "Invalid date range." }, { status: 400 });
    }
    filenameSuffix = `${from}_to_${to}`;
  }

  try {
    // Paginate through all matching records so exports never silently truncate
    const { items } = await supabaseRepository.queryAllLinks({
      creator,
      startUtc: bounds?.startUtc || null,
      endUtc: bounds?.endUtc || null,
      status,
      batchSize: 500,
    });

    // Prefer resolved canonical URL over shortened share URL
    const lines = items.map((item) => item.resolved_url || item.original_url).join("\n");
    const safeCreator = creator || "all-creators";
    const filename = `vmogsu-archive-${safeCreator}-${filenameSuffix}.txt`;

    return new NextResponse(lines + (lines ? "\n" : ""), {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Exported-Count": String(items.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Export failed." },
      { status: 500 }
    );
  }
}
