import { DEFAULT_CREATOR } from "./constants.js";
import { getIstDayBoundsUtc, getTodayIst } from "./istDate.js";

function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !serviceKey) {
    throw new Error(
      "Database is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your environment."
    );
  }
  return { url, serviceKey };
}

export function isDatabaseConfigured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function supabaseFetch(path, options = {}) {
  const { url, serviceKey } = getSupabaseConfig();
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  const response = await fetch(`${url}/rest/v1${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });
  return response;
}

function parseContentRangeTotal(header) {
  if (!header) return 0;
  const parts = header.split("/");
  if (parts.length !== 2 || parts[1] === "*") return 0;
  const n = Number(parts[1]);
  return Number.isFinite(n) ? n : 0;
}

export const supabaseRepository = {
  async listCreators() {
    const res = await supabaseFetch(
      "/creators?select=id,username,display_name,is_default,created_at&order=is_default.desc,created_at.asc"
    );
    if (!res.ok) {
      throw new Error(`Failed to load creators (HTTP ${res.status}).`);
    }
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) {
      return [DEFAULT_CREATOR];
    }
    return data;
  },

  async createCreator({ username, display_name }) {
    const res = await supabaseFetch("/creators", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ username, display_name, is_default: false }),
    });
    if (res.status === 409) {
      const err = new Error(`Creator @${username} already exists.`);
      err.code = "DUPLICATE";
      throw err;
    }
    if (!res.ok) {
      throw new Error(`Failed to add creator (HTTP ${res.status}).`);
    }
    const rows = await res.json();
    return rows[0];
  },

  async findDuplicate({ videoId, canonicalUrl }) {
    if (videoId) {
      const res = await supabaseFetch(
        `/tiktok_links?select=id,video_id,canonical_url,original_url,creator_username,upload_timestamp,upload_date_ist,verification_status&video_id=eq.${encodeURIComponent(
          videoId
        )}&limit=1`
      );
      if (!res.ok) throw new Error(`Duplicate lookup failed (HTTP ${res.status}).`);
      const rows = await res.json();
      if (rows.length > 0) return rows[0];
    }
    if (canonicalUrl) {
      const res = await supabaseFetch(
        `/tiktok_links?select=id,video_id,canonical_url,original_url,creator_username,upload_timestamp,upload_date_ist,verification_status&canonical_url=eq.${encodeURIComponent(
          canonicalUrl
        )}&limit=1`
      );
      if (!res.ok) throw new Error(`Duplicate lookup failed (HTTP ${res.status}).`);
      const rows = await res.json();
      if (rows.length > 0) return rows[0];
    }
    return null;
  },

  async insertLink(record) {
    const res = await supabaseFetch("/tiktok_links", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(record),
    });
    if (res.status === 409) {
      const err = new Error("Duplicate link already exists in the archive.");
      err.code = "DUPLICATE";
      throw err;
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Failed to save link (HTTP ${res.status})${text ? `: ${text}` : ""}`);
    }
    const rows = await res.json();
    return rows[0];
  },

  async queryLinks({ creator, startUtc, endUtc, status, limit = 100, offset = 0 }) {
    const safeLimit = Math.min(Math.max(1, Number(limit) || 100), 500);
    const safeOffset = Math.max(0, Number(offset) || 0);

    const params = new URLSearchParams();
    params.set(
      "select",
      "id,video_id,canonical_url,original_url,resolved_url,creator_username,content_type,upload_timestamp,upload_date_ist,verification_status,notes,date_added"
    );
    if (creator) {
      params.append("creator_username", `eq.${creator}`);
    }
    if (status && ["decoded_snowflake", "verified", "unverified"].includes(status)) {
      params.append("verification_status", `eq.${status}`);
    }
    if (startUtc) {
      params.append("upload_timestamp", `gte.${startUtc}`);
    }
    if (endUtc) {
      params.append("upload_timestamp", `lt.${endUtc}`);
    }
    params.set("order", "upload_timestamp.desc.nullslast,date_added.desc");
    params.set("limit", String(safeLimit));
    params.set("offset", String(safeOffset));

    const res = await supabaseFetch(`/tiktok_links?${params.toString()}`, {
      headers: { Prefer: "count=exact" },
    });
    if (!res.ok) {
      throw new Error(`Failed to query links (HTTP ${res.status}).`);
    }
    const items = await res.json();
    const total = parseContentRangeTotal(res.headers.get("content-range")) || safeOffset + items.length;
    const hasMore = safeOffset + items.length < total;
    return { items, total, limit: safeLimit, offset: safeOffset, hasMore };
  },

  async queryAllLinks({ creator, startUtc, endUtc, status, batchSize = 500 }) {
    const safeBatch = Math.min(Math.max(1, Number(batchSize) || 500), 500);
    const allItems = [];
    let offset = 0;
    let total = 0;

    while (true) {
      const page = await this.queryLinks({
        creator,
        startUtc,
        endUtc,
        status,
        limit: safeBatch,
        offset,
      });
      total = page.total;
      if (!page.items.length) break;
      allItems.push(...page.items);
      offset += page.items.length;
      if (!page.hasMore) break;
    }

    return { items: allItems, total };
  },

  async getDashboardStats({ creator }) {
    const todayIst = getTodayIst();
    const todayBounds = getIstDayBoundsUtc(todayIst);
    const creatorFilter = creator ? `&creator_username=eq.${encodeURIComponent(creator)}` : "";

    const [totalRes, todayRes, latestRes, unverifiedRes] = await Promise.all([
      supabaseFetch(`/tiktok_links?select=id${creatorFilter}&limit=1`, {
        headers: { Prefer: "count=exact" },
      }),
      supabaseFetch(
        `/tiktok_links?select=id${creatorFilter}&date_added=gte.${encodeURIComponent(
          todayBounds.startUtc
        )}&date_added=lt.${encodeURIComponent(todayBounds.endUtc)}&limit=1`,
        { headers: { Prefer: "count=exact" } }
      ),
      supabaseFetch(
        `/tiktok_links?select=id,video_id,original_url,resolved_url,creator_username,content_type,upload_timestamp,upload_date_ist,verification_status,date_added${creatorFilter}&order=date_added.desc&limit=8`
      ),
      supabaseFetch(
        `/tiktok_links?select=id${creatorFilter}&verification_status=eq.unverified&limit=1`,
        { headers: { Prefer: "count=exact" } }
      ),
    ]);

    if (!totalRes.ok || !todayRes.ok || !latestRes.ok || !unverifiedRes.ok) {
      throw new Error("Failed to load dashboard statistics from Supabase.");
    }

    return {
      totalCollected: parseContentRangeTotal(totalRes.headers.get("content-range")),
      collectedToday: parseContentRangeTotal(todayRes.headers.get("content-range")),
      unverifiedCount: parseContentRangeTotal(unverifiedRes.headers.get("content-range")),
      todayIst,
      latestAdded: await latestRes.json(),
    };
  },

  async getLinkById(id) {
    const res = await supabaseFetch(
      `/tiktok_links?select=id,video_id,canonical_url,original_url,resolved_url,creator_username,content_type,upload_timestamp,upload_date_ist,verification_status,notes,date_added&id=eq.${encodeURIComponent(
        id
      )}&limit=1`
    );
    if (!res.ok) throw new Error(`Failed to fetch record (HTTP ${res.status}).`);
    const rows = await res.json();
    return rows[0] || null;
  },

  async deleteLinksByIds(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return 0;
    const escaped = ids.map((id) => `"${id}"`).join(",");
    const res = await supabaseFetch(`/tiktok_links?id=in.(${encodeURIComponent(escaped)})`, {
      method: "DELETE",
      headers: { Prefer: "return=representation" },
    });
    if (!res.ok) {
      throw new Error(`Failed to delete selected records (HTTP ${res.status}).`);
    }
    const deleted = await res.json();
    return Array.isArray(deleted) ? deleted.length : 0;
  },
};
