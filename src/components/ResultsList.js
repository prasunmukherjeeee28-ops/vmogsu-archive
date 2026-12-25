"use client";

import { formatIstDate, formatIstTime } from "../lib/istDate.js";

function statusBadge(status) {
  if (status === "verified") {
    return <span className="badge badge-verified">Verified</span>;
  }
  if (status === "decoded_snowflake") {
    return <span className="badge badge-decoded">Decoded Timestamp</span>;
  }
  return <span className="badge badge-unverified">Unverified</span>;
}

export default function ResultsList({
  items,
  total,
  filterLabel,
  utcBounds,
  selectedIds,
  onToggleSelect,
  onSelectAll,
  onClearSelection,
  onCopyAll,
  onCopyOne,
  onDeleteSelected,
  onExportTxt,
  deleting,
  loading,
  error,
  offset = 0,
  pageSize = 100,
  hasMore = false,
  onPrevPage,
  onNextPage,
}) {
  const allSelected = items.length > 0 && selectedIds.size === items.length;

  return (
    <section className="glass-card" aria-label="Search Results">
      <div className="section-head">
        <div>
          <h2 className="section-title">
            Matching Links ({total})
          </h2>
          <p className="section-desc">
            {items.length > 0
              ? `Showing ${offset + 1}–${offset + items.length} of ${total} · `
              : ""}
            {filterLabel || "Showing collected records"}
            {utcBounds
              ? ` · UTC window: ${utcBounds.startUtc} to ${utcBounds.endUtc} (excl.)`
              : ""}
          </p>
        </div>

        <div className="btn-row">
          <button
            type="button"
            className="btn btn-sm"
            disabled={items.length === 0}
            onClick={onCopyAll}
          >
            Copy All ({items.length})
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={items.length === 0}
            onClick={onExportTxt}
          >
            Export TXT
          </button>
        </div>
      </div>

      {error && (
        <div className="banner banner-err" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}

      {items.length > 0 && (
        <div className="bulk-bar">
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: "0.82rem",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              className="result-checkbox"
              style={{ marginTop: 0 }}
              checked={allSelected}
              onChange={(e) => (e.target.checked ? onSelectAll() : onClearSelection())}
            />
            <span>
              {selectedIds.size > 0
                ? `${selectedIds.size} selected`
                : `Select all (${items.length})`}
            </span>
          </label>

          <div className="btn-row">
            {selectedIds.size > 0 && (
              <>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={onClearSelection}
                >
                  Clear
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={onDeleteSelected}
                  disabled={deleting}
                >
                  {deleting ? "Deleting..." : `Delete Selected (${selectedIds.size})`}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="empty-state">Searching archived links...</div>
      ) : items.length === 0 ? (
        <div className="empty-state">
          No collected links matched this filter. Add public TikTok links above or widen the date range.
        </div>
      ) : (
        <div className="results-list">
          {items.map((item) => {
            const isSelected = selectedIds.has(item.id);
            const displayUrl = item.resolved_url || item.original_url;
            const hasDistinctOriginal =
              Boolean(item.resolved_url) && item.resolved_url !== item.original_url;

            return (
              <article
                className={`result-item ${isSelected ? "selected" : ""}`}
                key={item.id}
              >
                <input
                  type="checkbox"
                  className="result-checkbox"
                  aria-label={`Select link ${item.video_id || displayUrl}`}
                  checked={isSelected}
                  onChange={() => onToggleSelect(item.id)}
                />

                <div className="result-body">
                  <div className="result-top">
                    <div className="result-meta">
                      <strong style={{ color: "var(--text-primary)" }}>
                        @{item.creator_username}
                      </strong>
                      {item.content_type === "photo" && (
                        <span className="badge badge-photo">Photo</span>
                      )}
                      {statusBadge(item.verification_status)}
                      {item.video_id && (
                        <span style={{ color: "var(--text-muted)", fontSize: "0.73rem" }}>
                          ID: {item.video_id}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="result-meta" style={{ marginBottom: 4 }}>
                    <span>
                      Upload Date:{" "}
                      <strong style={{ color: "var(--text-primary)" }}>
                        {item.upload_timestamp ? formatIstDate(item.upload_timestamp) : "Unverified"}
                      </strong>
                    </span>
                    <span>
                      Time:{" "}
                      <strong style={{ color: "var(--accent-sky)" }}>
                        {item.upload_timestamp ? formatIstTime(item.upload_timestamp) : "Unknown"}
                      </strong>
                    </span>
                  </div>

                  <a
                    href={displayUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="result-url"
                  >
                    {displayUrl}
                  </a>

                  {hasDistinctOriginal && (
                    <div
                      style={{
                        fontSize: "0.72rem",
                        color: "var(--text-muted)",
                        marginBottom: 8,
                        wordBreak: "break-all",
                      }}
                    >
                      Submitted: {item.original_url}
                    </div>
                  )}

                  {item.notes && <p className="result-note">{item.notes}</p>}

                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onCopyOne(displayUrl, "Copied TikTok URL")}
                    >
                      Copy Link
                    </button>
                    <a
                      href={displayUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-ghost btn-sm"
                    >
                      Open Post ↗
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {(offset > 0 || hasMore) && (
        <div className="bulk-bar" style={{ marginTop: 12, marginBottom: 0 }}>
          <span style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>
            Page {Math.floor(offset / pageSize) + 1} of {Math.max(1, Math.ceil(total / pageSize))}
          </span>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-sm"
              disabled={offset <= 0 || loading}
              onClick={onPrevPage}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!hasMore || loading}
              onClick={onNextPage}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
