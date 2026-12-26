import { parseWaybackCdxRows, buildWaybackCdxUrl } from "./waybackDiscovery.js";
import { isDatabaseConfigured } from "./db.js";

function config() {
  const url = (process.env.SUPABASE_URL || "").replace(/\\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) throw new Error("Database is not configured.");
  return { url, key };
}

async function rest(path, options = {}) {
  const { url, key } = config();
  return fetch(`${url}/rest/v1${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
}

export const waybackRepository = {
  async listCandidates({ creator, status = "pending", limit = 100 }) {
    const params = new URLSearchParams({
      select: "id,creator_username,video_id,canonical_url,source,capture_timestamp,review_status,created_at,reviewed_at",
      order: "capture_timestamp.desc",
      limit: String(Math.min(Math.max(Number(limit) || 100, 1), 200)),
    });
    if (creator) params.set("creator_username", `eq.${creator}`);
    if (status && status !== "all") params.set("review_status", `eq.${status}`);
    const res = await rest(`/wayback_discovery_candidates?${params.toString()}`);
    if (!res.ok) throw new Error(`Could not load Wayback candidates (HTTP ${res.status}). Run database/wayback_discovery.sql first.`);
    return res.json();
  },

  async upsertCandidates(candidates) {
    if (!candidates.length) return 0;
    const res = await rest("/wayback_discovery_candidates?on_conflict=canonical_url", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify(candidates),
    });
    if (!res.ok) throw new Error(`Could not save Wayback candidates (HTTP ${res.status}). Run database/wayback_discovery.sql first.`);
    const rows = await res.json();
    return rows.length;
  },

  async getCandidate(id) {
    const params = new URLSearchParams({
      select: "id,creator_username,video_id,canonical_url,original_url,source,capture_timestamp,review_status",
      id: `eq.${id}`,
      limit: "1",
    });
    const res = await rest(`/wayback_discovery_candidates?${params.toString()}`);
    if (!res.ok) throw new Error(`Could not load candidate (HTTP ${res.status}).`);
    return (await res.json())[0] || null;
  },

  async setCandidateStatus(id, status, importedLinkId = null) {
    const params = new URLSearchParams({ id: `eq.${id}` });
    const patch = {
      review_status: status,
      reviewed_at: new Date().toISOString(),
      ...(importedLinkId ? { imported_link_id: importedLinkId } : {}),
    };
    const res = await rest(`/wayback_discovery_candidates?${params.toString()}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(`Could not update candidate (HTTP ${res.status}).`);
    return (await res.json())[0] || null;
  },
};

export async function scanWaybackCreator(username, options = {}) {
  if (!isDatabaseConfigured()) throw new Error("Database is not configured.");
  const fetchFn = options.fetchFn || fetch;
  const timeoutMs = Number.isFinite(options.timeoutMs)
    ? Math.max(1, options.timeoutMs)
    : 12_000;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  let responseText;

  try {
    response = await fetchFn(buildWaybackCdxUrl(username), {
      headers: { Accept: "application/json", "User-Agent": "VMOGSU-Archive/1.1 (public CDX index lookup)" },
      signal: controller.signal,
      cache: "no-store",
    });

    if (response.status === 429) {
      const err = new Error("Internet Archive CDX rate limit (HTTP 429). Stop scanning and respect the Retry-After header.");
      err.status = 429;
      err.retryAfter = response.headers?.get?.("retry-after") || null;
      throw err;
    }
    if (!response.ok) {
      const err = new Error(`Internet Archive CDX returned HTTP ${response.status}. No retry was attempted.`);
      err.status = 502;
      throw err;
    }

    // Keep the timeout active until the complete response body has been read.
    responseText = await response.text();
  } catch (error) {
    if (controller.signal.aborted || error?.name === "AbortError") {
      const timeoutError = new Error("Internet Archive CDX request timed out. No retry was attempted.");
      timeoutError.status = 504;
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  let payload;
  try {
    payload = JSON.parse(responseText);
  } catch {
    const err = new Error("Wayback CDX returned a non-JSON response. No retry was attempted.");
    err.status = 502;
    throw err;
  }
  if (!Array.isArray(payload)) {
    const err = new Error("Wayback CDX response had an unexpected format.");
    err.status = 502;
    throw err;
  }

  const candidates = parseWaybackCdxRows(payload, username);
  const inserted = await waybackRepository.upsertCandidates(candidates);
  return { found: candidates.length, newlyQueued: inserted, candidates };
}
