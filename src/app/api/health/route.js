import { NextResponse } from "next/server";
import { isReadProtectionEnabled } from "../../../lib/auth.js";
import { DEFAULT_CREATOR, TIMEZONE_IST } from "../../../lib/constants.js";
import { isDatabaseConfigured } from "../../../lib/db.js";
import { getTodayIst } from "../../../lib/istDate.js";
import { isSharedRateLimitConfigured } from "../../../lib/rateLimiter.js";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "VMOGSU ARCHIVE",
    databaseConfigured: isDatabaseConfigured(),
    adminKeyConfigured: Boolean(
      process.env.ADMIN_API_KEY && process.env.ADMIN_API_KEY.trim().length >= 8
    ),
    readProtectionEnabled: isReadProtectionEnabled(),
    rateLimitBackend: isSharedRateLimitConfigured() ? "upstash-redis" : "memory-fallback",
    defaultCreator: DEFAULT_CREATOR.username,
    timezone: TIMEZONE_IST,
    todayIst: getTodayIst(),
  });
}
