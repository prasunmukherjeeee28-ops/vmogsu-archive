import { NextResponse } from "next/server";
import { verifyAdminRequest, verifyReadRequest } from "../../../../lib/auth.js";
import { isDatabaseConfigured, supabaseRepository } from "../../../../lib/db.js";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request, { params }) {
  const auth = verifyReadRequest(request);
  if (!auth.authorized) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.configured ? 401 : 503 }
    );
  }

  // Next.js 16 requires awaiting dynamic route params
  const { id } = await params;
  if (!id || !UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "Invalid record ID." }, { status: 400 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Database not configured." }, { status: 503 });
  }
  try {
    const record = await supabaseRepository.getLinkById(id);
    if (!record) {
      return NextResponse.json({ ok: false, error: "Record not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, record });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Lookup failed." },
      { status: 500 }
    );
  }
}

export async function DELETE(request, { params }) {
  const auth = verifyAdminRequest(request);
  if (!auth.authorized) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.configured ? 401 : 503 }
    );
  }

  // Next.js 16 requires awaiting dynamic route params
  const { id } = await params;
  if (!id || !UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "Invalid record ID." }, { status: 400 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Database not configured." }, { status: 503 });
  }
  try {
    const deletedCount = await supabaseRepository.deleteLinksByIds([id]);
    if (deletedCount === 0) {
      return NextResponse.json({ ok: false, error: "Record not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, deletedCount });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Delete failed." },
      { status: 500 }
    );
  }
}
