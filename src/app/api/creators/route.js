import { NextResponse } from "next/server";
import { verifyAdminRequest, verifyReadRequest } from "../../../lib/auth.js";
import { DEFAULT_CREATOR } from "../../../lib/constants.js";
import { isDatabaseConfigured, supabaseRepository } from "../../../lib/db.js";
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
    return NextResponse.json({
      ok: true,
      configured: false,
      creators: [DEFAULT_CREATOR],
    });
  }

  try {
    const creators = await supabaseRepository.listCreators();
    return NextResponse.json({ ok: true, configured: true, creators });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load creators." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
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
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const username = normalizeUsername(body.username);
  const displayName = typeof body.display_name === "string" ? body.display_name.trim() : "";

  if (!username) {
    return NextResponse.json(
      { ok: false, error: "Invalid TikTok username (2-24 chars: letters, digits, dot, underscore)." },
      { status: 400 }
    );
  }

  if (!displayName || displayName.length > 80) {
    return NextResponse.json(
      { ok: false, error: "Display name is required (1-80 characters)." },
      { status: 400 }
    );
  }

  try {
    const creator = await supabaseRepository.createCreator({
      username,
      display_name: displayName,
    });
    return NextResponse.json({ ok: true, creator }, { status: 201 });
  } catch (err) {
    if (err && err.code === "DUPLICATE") {
      return NextResponse.json({ ok: false, error: err.message }, { status: 409 });
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to add creator." },
      { status: 500 }
    );
  }
}
