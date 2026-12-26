import { NextResponse } from "next/server";
import { verifyAdminRequest } from "../../../../lib/auth.js";
import { isDatabaseConfigured, supabaseRepository } from "../../../../lib/db.js";
import { processSingleUrl } from "../../../../lib/archiveService.js";
import { waybackRepository } from "../../../../lib/waybackRepository.js";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(request, { params }) {
  const auth = verifyAdminRequest(request);
  if (!auth.authorized) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.configured ? 401 : 503 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ ok: false, error: "Database is not configured." }, { status: 503 });
  }

  const { id } = await params;
  if (!UUID_RE.test(id || "")) {
    return NextResponse.json({ ok: false, error: "Invalid candidate ID." }, { status: 400 });
  }
  let body;
  try { body = await request.json(); } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }
  if (!["approve", "reject"].includes(body.action)) {
    return NextResponse.json({ ok: false, error: "Action must be approve or reject." }, { status: 400 });
  }

  try {
    const candidate = await waybackRepository.getCandidate(id);
    if (!candidate) return NextResponse.json({ ok: false, error: "Candidate not found." }, { status: 404 });
    if (candidate.review_status !== "pending") {
      return NextResponse.json({ ok: false, error: "This candidate has already been reviewed." }, { status: 409 });
    }

    if (body.action === "reject") {
      const updated = await waybackRepository.setCandidateStatus(id, "rejected");
      return NextResponse.json({ ok: true, candidate: updated });
    }

    const existing = await supabaseRepository.findDuplicate({
      videoId: candidate.video_id,
      canonicalUrl: candidate.canonical_url,
    });
    if (existing) {
      const updated = await waybackRepository.setCandidateStatus(id, "already_archived", existing.id);
      return NextResponse.json({ ok: true, alreadyArchived: true, candidate: updated });
    }

    const processed = await processSingleUrl(candidate.canonical_url, {
      creatorUsername: candidate.creator_username,
    });
    if (!processed.ok) {
      return NextResponse.json({ ok: false, error: processed.error || "TikTok URL validation failed." }, { status: 400 });
    }
    const saved = await supabaseRepository.insertLink({
      ...processed.record,
      notes: [
        processed.record.notes,
        `Discovered in Internet Archive CDX; capture timestamp: ${candidate.capture_timestamp} (capture time, not publication time).`,
      ].filter(Boolean).join(" ").slice(0, 500),
    });
    const updated = await waybackRepository.setCandidateStatus(id, "imported", saved.id);
    return NextResponse.json({ ok: true, alreadyArchived: false, record: saved, candidate: updated });
  } catch (error) {
    if (error?.code === "DUPLICATE") {
      return NextResponse.json({ ok: false, error: "This link is already in the archive. Refresh the queue." }, { status: 409 });
    }
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Could not review candidate." },
      { status: 500 }
    );
  }
}
