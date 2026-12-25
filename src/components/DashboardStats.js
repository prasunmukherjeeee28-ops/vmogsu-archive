"use client";

import { formatIstDate, formatIstTime } from "../lib/istDate.js";

function statusLabel(status) {
  if (status === "verified") return "Verified";
  if (status === "decoded_snowflake") return "Decoded";
  return "Unverified";
}

function statusClass(status) {
  if (status === "verified") return "badge badge-verified";
  if (status === "decoded_snowflake") return "badge badge-decoded";
  return "badge badge-unverified";
}

export default function DashboardStats({
  stats,
  activeCreator,
  activeCreatorDisplayName,
  onCopy,
}) {
  const latest = Array.isArray(stats?.latestAdded) ? stats.latestAdded : [];

  return (
    <section className="stack" aria-label="Archive Dashboard">
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Total Collected</div>
          <div className="stat-value">{stats ? stats.totalCollected : "—"}</div>
          <div className="stat-meta">Collected links only</div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Collected Today</div>
          <div className="stat-value">{stats ? stats.collectedToday : "—"}</div>
          <div className="stat-meta">{stats?.todayIst ? `${stats.todayIst} IST` : "Asia/Kolkata"}</div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Active Creator</div>
          <div className="stat-value stat-value-accent">
            {activeCreator === "all" ? "All Creators" : `@${activeCreator}`}
          </div>
          <div className="stat-meta">
            {activeCreator === "all" ? "Combined view" : activeCreatorDisplayName || "Tracked creator"}
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label">Unverified Records</div>
          <div className="stat-value">{stats ? stats.unverifiedCount : "—"}</div>
          <div className="stat-meta">Saved without invented dates</div>
        </div>
      </div>

      {latest.length > 0 && (
        <div className="glass-card">
          <div className="section-head" style={{ marginBottom: 10 }}>
            <div>
              <h2 className="section-title">Latest Added Links</h2>
              <p className="section-desc">Most recently archived public TikTok URLs.</p>
            </div>
          </div>

          <div className="latest-list">
            {latest.slice(0, 6).map((item) => {
              const displayUrl = item.resolved_url || item.original_url;
              return (
                <div className="latest-item" key={item.id}>
                  <div className="result-top" style={{ marginBottom: 0 }}>
                    <span style={{ fontSize: "0.78rem", fontWeight: 600 }}>
                      @{item.creator_username}
                    </span>
                    <span className={statusClass(item.verification_status)}>
                      {statusLabel(item.verification_status)}
                    </span>
                  </div>
                  <a
                    href={displayUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="latest-url"
                    title={displayUrl}
                  >
                    {displayUrl}
                  </a>
                  <div className="result-meta" style={{ justifyContent: "space-between", fontSize: "0.72rem" }}>
                    <span>
                      {item.upload_timestamp
                        ? `${formatIstDate(item.upload_timestamp)} · ${formatIstTime(item.upload_timestamp)}`
                        : "Upload date unverified"}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ minHeight: 26, padding: "0 8px", fontSize: "0.7rem" }}
                      onClick={() => onCopy(displayUrl, "Copied URL")}
                    >
                      Copy
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
